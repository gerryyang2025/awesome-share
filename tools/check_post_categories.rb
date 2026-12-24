#!/usr/bin/env ruby
# frozen_string_literal: true

require "date"
require "jekyll"
require "yaml"

paths = ARGV.empty? ? Dir["_posts/**/*.{markdown,md}"].sort : ARGV
abort "No posts found. Run from the repository root or specify post paths." if paths.empty?

errors = 0
paths.each do |path|
  # Read the original value before Jekyll splits string categories on whitespace.
  header = File.read(path)[Jekyll::Document::YAML_FRONT_MATTER_REGEXP, 1]
  next unless header

  data = YAML.safe_load(header, permitted_classes: [Date, Time]) || {}
  unless data.is_a?(Hash)
    warn "#{path}: Front Matter 应为 YAML 键值对。"
    errors += 1
    next
  end

  categories = data["categories"]
  next unless categories.is_a?(String)

  parts = categories.split
  next unless parts.size > 1

  line = header.lines.index { |text| text.match?(/\A\s*["']?categories["']?\s*:/) }
  location = line ? "#{path}:#{line + 1}" : path
  warn "#{location}: Jekyll 会将 #{categories.inspect} 拆为 #{parts.inspect}。" \
       "单个分类请写 categories: #{[parts.join(' ')].inspect}，多级分类请显式列出各级。"
  errors += 1
rescue Psych::Exception => e
  warn "#{path}: #{e.message}"
  errors += 1
end

abort "Found #{errors} category issue(s)." if errors.positive?
puts "Checked #{paths.size} post(s), categories OK."
