#!/usr/bin/env ruby
# frozen_string_literal: true

# Query and update Agent Skills installed in this repository.
# Skills live under .cursor/skills/. Remote copies are recorded in
# .cursor/skills-sources.json so updates can fetch the same upstream path.
#
# Usage (repository root):
#   ruby tools/manage_skills.rb list
#   ruby tools/manage_skills.rb check [name...]
#   ruby tools/manage_skills.rb update [--dry-run] [--force] [name...]
#   ruby tools/manage_skills.rb -h

require "digest"
require "fileutils"
require "find"
require "json"
require "open3"
require "optparse"
require "pathname"
require "tmpdir"

REPO_ROOT = Pathname.new(__dir__).join("..").expand_path
SOURCES_PATH = REPO_ROOT.join(".cursor/skills-sources.json")
SKIP_NAMES = %w[.DS_Store __pycache__ .git].freeze

def abort_with(message, code = 1)
  warn message
  exit code
end

def load_sources
  abort_with("Missing #{SOURCES_PATH.relative_path_from(REPO_ROOT)}") unless SOURCES_PATH.file?

  data = JSON.parse(SOURCES_PATH.read(encoding: "UTF-8"))
  abort_with("#{SOURCES_PATH.basename} must be a JSON object") unless data.is_a?(Hash)

  install_dir = REPO_ROOT.join(data.fetch("install_dir", ".cursor/skills"))
  skills = data["skills"]
  abort_with("#{SOURCES_PATH.basename} needs a skills object") unless skills.is_a?(Hash)

  [install_dir, skills]
end

def installed_skill_dirs(install_dir)
  return [] unless install_dir.directory?

  install_dir.children.select { |path| path.directory? && path.join("SKILL.md").file? }.sort
end

def skill_record(skills, name)
  record = skills[name]
  return { "kind" => "untracked" } unless record.is_a?(Hash)

  record
end

def read_front_matter(skill_md)
  text = skill_md.read(encoding: "UTF-8")
  match = text.match(/\A---\s*\n(.*?)\n---\s*\n/m)
  match ? match[1] : ""
end

def skill_version(skill_dir)
  release = skill_dir.join("skill-release.json")
  if release.file?
    version = JSON.parse(release.read(encoding: "UTF-8"))["version"]
    return version.to_s unless version.to_s.empty?
  end

  plugin = skill_dir.join(".claude-plugin/plugin.json")
  if plugin.file?
    version = JSON.parse(plugin.read(encoding: "UTF-8"))["version"]
    return version.to_s unless version.to_s.empty?
  end

  skill_md = skill_dir.join("SKILL.md")
  if skill_md.file?
    front = read_front_matter(skill_md)
    if (match = front.match(/^[ \t]*version:\s*["']?([^"'\n]+)/))
      return match[1].strip
    end
  end

  package = skill_dir.join("package.json")
  if package.file?
    version = JSON.parse(package.read(encoding: "UTF-8"))["version"]
    return version.to_s unless version.to_s.empty?
  end

  "-"
rescue JSON::ParserError
  "-"
end

def source_label(record)
  case record["kind"]
  when "local"
    "local"
  when "git"
    repo = record["repo"].to_s.sub(/\.git\z/, "").sub(%r{\Ahttps://github.com/}, "")
    path = record["path"].to_s
    path.empty? || path == "." ? repo : "#{repo}:#{path}"
  else
    "untracked"
  end
end

def content_hash(root, ignore: [])
  ignore_set = ignore.map(&:to_s)
  digest = Digest::SHA256.new
  files = []
  Find.find(root.to_s) do |path|
    base = File.basename(path)
    if File.directory?(path)
      Find.prune if SKIP_NAMES.include?(base) && path != root.to_s
      next
    end
    next unless File.file?(path)
    next if SKIP_NAMES.include?(base)

    rel = Pathname.new(path).relative_path_from(root).to_s
    next if ignore_set.include?(rel)

    files << [rel, path]
  end

  files.sort_by! { |rel, _| rel.b }
  files.each do |rel, path|
    data = File.binread(path)
    digest.update(rel)
    digest.update("\0")
    digest.update(data.bytesize.to_s)
    digest.update("\0")
    digest.update(data)
  end
  digest.hexdigest
end

def copy_entry(src, dest)
  if src.directory?
    FileUtils.mkdir_p(dest)
    src.children.each do |child|
      next if SKIP_NAMES.include?(child.basename.to_s)

      copy_entry(child, dest.join(child.basename))
    end
  elsif src.file?
    FileUtils.mkdir_p(dest.dirname)
    FileUtils.cp(src, dest)
    FileUtils.chmod(src.stat.mode, dest)
  else
    abort_with("Unsupported source entry: #{src}")
  end
end

def package_skill(clone_dir, record, staging)
  FileUtils.mkdir_p(staging)
  source_root = record["path"].to_s
  source_root = "." if source_root.empty?
  skill_src = clone_dir.join(source_root)
  abort_with("Upstream path missing: #{record['repo']} #{source_root}") unless skill_src.exist?

  includes = record["include"]
  if includes.is_a?(Array) && !includes.empty?
    includes.each do |name|
      src = skill_src.join(name)
      abort_with("Upstream include missing: #{src}") unless src.exist?

      copy_entry(src, staging.join(name))
    end
  else
    copy_entry(skill_src, staging)
  end

  Array(record["extras"]).each do |extra|
    abort_with("extras entries need from/to") unless extra.is_a?(Hash)

    src = clone_dir.join(extra.fetch("from"))
    abort_with("Upstream extra missing: #{src}") unless src.exist?

    copy_entry(src, staging.join(extra.fetch("to")))
  end
end

def git!(*args, chdir: nil)
  env = { "GIT_TERMINAL_PROMPT" => "0" }
  stdout, stderr, status = if chdir
                             Open3.capture3(env, "git", *args, chdir: chdir.to_s)
                           else
                             Open3.capture3(env, "git", *args)
                           end
  return stdout if status.success?

  abort_with("git #{args.join(' ')} failed:\n#{stderr}")
end

def ensure_git!
  _, status = Open3.capture2e("git", "--version")
  abort_with("git is required to check or update skills") unless status.success?
end

def clone_repo(cache, repo, ref)
  key = "#{repo}@@#{ref}"
  return cache[key] if cache[key]

  dest = Pathname.new(Dir.mktmpdir("skill-src-", cache[:tmpdir]))
  args = ["clone", "--depth", "1", "--single-branch"]
  args += ["--branch", ref] unless ref.to_s.empty?
  args += [repo, dest.to_s]
  git!(*args)
  cache[key] = dest
  dest
end

def selected_names(install_dir, skills, names)
  installed = installed_skill_dirs(install_dir).map { |path| path.basename.to_s }
  known = (installed + skills.keys).uniq.sort
  return known if names.empty?

  missing = names - known
  abort_with("Unknown skill(s): #{missing.join(', ')}", 2) unless missing.empty?

  names
end

def dirty_skill?(skill_dir)
  rel = skill_dir.relative_path_from(REPO_ROOT).to_s
  stdout = git!("status", "--porcelain", "--", rel, chdir: REPO_ROOT)
  !stdout.strip.empty?
end

def print_table(rows, headers)
  widths = headers.map(&:length)
  rows.each do |row|
    row.each_with_index { |cell, i| widths[i] = [widths[i], cell.to_s.length].max }
  end
  fmt = widths.map { |w| "%-#{w}s" }.join("  ")
  puts format(fmt, *headers)
  puts widths.map { |w| "-" * w }.join("  ")
  rows.each { |row| puts format(fmt, *row) }
end

def cmd_list(install_dir, skills)
  rows = installed_skill_dirs(install_dir).map do |dir|
    name = dir.basename.to_s
    record = skill_record(skills, name)
    [name, skill_version(dir), record["kind"] || "untracked", source_label(record)]
  end

  missing = skills.keys - rows.map(&:first)
  missing.sort.each do |name|
    record = skill_record(skills, name)
    rows << [name, "-", record["kind"] || "untracked", "#{source_label(record)} (missing)"]
  end

  if rows.empty?
    puts "No project skills found under #{install_dir.relative_path_from(REPO_ROOT)}"
    return 0
  end

  print_table(rows, %w[NAME VERSION KIND SOURCE])
  0
end

def remote_package(cache, record)
  clone_dir = clone_repo(cache, record.fetch("repo"), record["ref"].to_s)
  staging = Pathname.new(Dir.mktmpdir("skill-pkg-", cache[:tmpdir]))
  package_skill(clone_dir, record, staging)
  staging
end

def compare_skill(install_dir, name, record, cache)
  dest = install_dir.join(name)
  kind = record["kind"] || "untracked"

  unless dest.directory? && dest.join("SKILL.md").file?
    return [name, "missing", "-", "-", source_label(record)]
  end

  local_version = skill_version(dest)
  case kind
  when "local"
    [name, "local", local_version, local_version, "this repository"]
  when "untracked"
    [name, "untracked", local_version, "-", "add it to .cursor/skills-sources.json"]
  when "git"
    staging = remote_package(cache, record)
    keep = Array(record["keep"])
    local_hash = content_hash(dest, ignore: keep)
    remote_hash = content_hash(staging, ignore: keep)
    remote_version = skill_version(staging)
    status = local_hash == remote_hash ? "up_to_date" : "outdated"
    [name, status, local_version, remote_version, source_label(record)]
  else
    [name, "failed", local_version, "-", "unknown kind #{kind}"]
  end
rescue StandardError => e
  [name, "failed", skill_version(install_dir.join(name)), "-", e.message]
end

def cmd_check(install_dir, skills, names)
  ensure_git!
  selected = selected_names(install_dir, skills, names)
  rows = []
  Dir.mktmpdir("skills-check-") do |tmpdir|
    cache = { tmpdir: tmpdir }
    selected.each do |name|
      rows << compare_skill(install_dir, name, skill_record(skills, name), cache)
    end
  end

  print_table(rows, %w[NAME STATUS LOCAL REMOTE SOURCE])
  failed = rows.any? { |row| %w[outdated missing failed].include?(row[1]) }
  failed ? 1 : 0
end

def replace_skill(dest, staging, keep)
  kept = {}
  keep.each do |rel|
    path = dest.join(rel)
    kept[rel] = path.binread if path.file?
  end

  backup = dest.dirname.join(".#{dest.basename}.bak-#{Process.pid}")
  FileUtils.rm_rf(backup)
  FileUtils.mv(dest, backup) if dest.exist?

  begin
    FileUtils.mkdir_p(dest)
    staging.children.each do |child|
      copy_entry(child, dest.join(child.basename))
    end
    kept.each do |rel, content|
      path = dest.join(rel)
      FileUtils.mkdir_p(path.dirname)
      path.binwrite(content)
    end
    FileUtils.rm_rf(backup)
  rescue StandardError
    FileUtils.rm_rf(dest)
    FileUtils.mv(backup, dest) if backup.exist?
    raise
  end
end

def cmd_update(install_dir, skills, names, dry_run:, force:)
  ensure_git!
  selected = selected_names(install_dir, skills, names)
  rows = []
  changed = false

  Dir.mktmpdir("skills-update-") do |tmpdir|
    cache = { tmpdir: tmpdir }
    selected.each do |name|
      record = skill_record(skills, name)
      dest = install_dir.join(name)
      kind = record["kind"] || "untracked"

      if kind == "local"
        rows << [name, "skipped", "local skill"]
        next
      end
      if kind != "git"
        rows << [name, "skipped", "no recorded git source"]
        next
      end
      unless dest.directory?
        rows << [name, "failed", "skill directory missing"]
        next
      end
      if dirty_skill?(dest) && !force
        rows << [name, "skipped", "local changes; commit, stash, or pass --force"]
        next
      end

      begin
        staging = remote_package(cache, record)
        keep = Array(record["keep"])
        local_hash = content_hash(dest, ignore: keep)
        remote_hash = content_hash(staging, ignore: keep)
        if local_hash == remote_hash
          rows << [name, "up_to_date", skill_version(dest)]
          next
        end

        if dry_run
          rows << [name, "would_update", "#{skill_version(dest)} -> #{skill_version(staging)}"]
        else
          replace_skill(dest, staging, keep)
          changed = true
          rows << [name, "updated", "#{skill_version(dest)}"]
        end
      rescue StandardError => e
        rows << [name, "failed", e.message]
      end
    end
  end

  print_table(rows, %w[NAME STATUS DETAIL])
  if changed
    puts
    puts "Review the diff with:  git diff -- .cursor/skills"
  elsif dry_run
    puts
    puts "Dry run only. Re-run without --dry-run to write files."
  end

  rows.any? { |row| row[1] == "failed" } ? 1 : 0
end

def color_enabled?
  $stdout.tty? && ENV["NO_COLOR"].to_s.empty? && ENV["TERM"] != "dumb"
end

def paint(text, code)
  return text unless color_enabled?

  "\033[#{code}m#{text}\033[0m"
end

def usage_line(command, description, color)
  "  #{paint(command.ljust(36), color)}  #{description}"
end

def usage
  skill = "34"
  help = "1"
  <<~TEXT
    #{paint("Usage:", "1")}  ./optools skill <command> [args]

    #{paint("Query", "1;#{skill}")}
    #{usage_line("./optools skill list", "Show skills installed under .cursor/skills", skill)}
    #{usage_line("./optools skill check [name...]", "Compare remote skills with the recorded upstream sources", skill)}

    #{paint("Update", "1;#{skill}")}
    #{usage_line("./optools skill update", "Replace outdated remote skills with the upstream copy", skill)}
    #{usage_line("--dry-run", "Show what would change without writing files", skill)}
    #{usage_line("--force", "Overwrite a skill directory that has local git changes", skill)}

    #{paint("Help", "1")}
    #{usage_line("./optools skill", "Show this help", help)}
    #{usage_line("./optools skill -h", "Show this help", help)}
  TEXT
end

def parse_update_options(argv)
  options = { dry_run: false, force: false }
  parser = OptionParser.new do |opts|
    opts.on("--dry-run", "Show what would change without writing files") { options[:dry_run] = true }
    opts.on("--force", "Overwrite a skill directory that has local git changes") { options[:force] = true }
  end
  parser.parse!(argv)
  [options, argv]
end

command = ARGV.shift
if command.nil? || %w[-h --help help].include?(command)
  puts usage
  exit 0
end

install_dir, skills = load_sources

code = case command
       when "list", "ls"
         cmd_list(install_dir, skills)
       when "check"
         cmd_check(install_dir, skills, ARGV)
       when "update"
         options, names = parse_update_options(ARGV)
         cmd_update(install_dir, skills, names, dry_run: options[:dry_run], force: options[:force])
       else
         warn "Unknown skill command: #{command}"
         warn usage
         2
       end

exit code
