#!/usr/bin/env ruby
# frozen_string_literal: true

require "kramdown"
require "kramdown-parser-gfm"

# Kramdown ignores the numbers in Markdown when emitting <ol>. Compare the
# source markers with the positions in each parsed list, including nested lists.
def check_list(list, lines)
  start = list.attr.fetch("start", "1").to_i
  first = list.options.fetch(:first_list_marker).to_i
  if first != start
    yield list.options[:location], "源码写了 #{first}.，页面会从 #{start}. 开始。检查上一项的代码块、说明或引用是否打断了列表。"
    return
  end

  markers = list.children.map do |item|
    line = lines.fetch(item.options[:location] - 1)
    line[/\A[ \t>]*(\d+)\.[ \t]/, 1]&.to_i
  end
  return if markers.all?(1) # Markdown also allows automatic numbering.

  markers.each_with_index do |number, index|
    next if number.nil? || number == start + index

    yield list.children[index].options[:location], "源码写了 #{number}.，页面显示 #{start + index}.。检查编号及句点后的空格。"
  end
end

def check_blocks(parent, lines, &report)
  blocks = parent.children.reject { |child| child.type == :blank }
  blocks.each_cons(3) do |left, code, right|
    next unless left.type == :ol && code.type == :codeblock && right.type == :ol
    next unless left.children.one? && left.options[:first_list_marker] == "1." && right.options[:first_list_marker] == "1."
    next if right.attr.key?("start")

    report.call(right.options[:location], "代码块前后各有一个从 1 开始的列表。若步骤连续，请将代码块缩进到上一项。")
  end
  blocks.each do |block|
    check_list(block, lines, &report) if block.type == :ol
    check_blocks(block, lines, &report) if block.block? && !block.children.empty?
  end
end

paths = ARGV.empty? ? Dir["_posts/**/*.{markdown,md}"].sort : ARGV
abort "No posts found. Run from the repository root or specify post paths." if paths.empty?

errors = 0
paths.each do |path|
  # Keep the original line numbers while excluding YAML from Markdown parsing.
  body = File.read(path).sub(/\A---[ \t]*\r?\n.*?^---[ \t]*\r?\n/m) { |yaml| "\n" * yaml.count("\n") }
  root = Kramdown::Document.new(body, input: "GFM").root
  check_blocks(root, body.lines) do |line, message|
    warn "#{path}:#{line}: #{message}"
    errors += 1
  end
end
abort "Found #{errors} ordered list issue(s)." if errors.positive?
puts "Checked #{paths.size} post(s), ordered lists OK."
