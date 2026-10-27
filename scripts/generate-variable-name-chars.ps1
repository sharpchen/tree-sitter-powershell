#!/usr/bin/env -S pwsh -noprofile -nologo

$parser_c = Get-Item $PSScriptRoot/../src/parser.c -ErrorAction Stop

$content = Get-Content $parser_c -Raw

# `treesitter generate` produces a symbol for aliased `VARIABLE_NAME_REGEX` in `ts_symbol_names[]`
if ($content -cnotmatch '\[(?<symbol>\w+)\]\s*=\s*"variable_name",') {
    Write-Error @'
    src/parser.c doesn't contain symbol name for $.variable_name(aliased).
    `VARIABLE_NAME_REGEX` might not be used at all in grammar.js.
'@ -ErrorAction Stop
}

# generated symbol name for the aliased VARIABLE_NAME_REGEX
$symbol_name = $MATCHES.symbol

# generated character set array name
$character_set_name = "${symbol_name}_character_set_1"

if (
    $content -cnotmatch
    "static const TSCharacterRange\s+${character_set_name}\[\]\s*=\s*\{(?<character_ranges>[\s\S]*?)\};"
) {
    Write-Error "static const TSCharacterRange ${character_set_name} not found." -ErrorAction Stop
}

@"
#include "tree_sitter/parser.h"

#ifndef TREE_SITTER_POWERSHELL_VARIABLE_NAME_CHARS_H_
#define TREE_SITTER_POWERSHELL_VARIABLE_NAME_CHARS_H_

// Generated from the character ranges emitted by tree-sitter for
// VARIABLE_NAME_REGEX /[\p{L}\p{Nd}_?]+/u.
static const TSCharacterRange VARIABLE_NAME_CHARACTER_SET[] = {
    $($MATCHES.character_ranges.Trim())
};

static inline bool is_variable_name_char(int32_t ch)
{
  return set_contains(VARIABLE_NAME_CHARACTER_SET,
      sizeof(VARIABLE_NAME_CHARACTER_SET) / sizeof(VARIABLE_NAME_CHARACTER_SET[0]), ch);
}

#endif
"@ > $PSScriptRoot/../src/variable_name_chars.h

if (Get-Command clang-format -ErrorAction Ignore) {
    clang-format -i -style=file $PSScriptRoot/../src/variable_name_chars.h
}
