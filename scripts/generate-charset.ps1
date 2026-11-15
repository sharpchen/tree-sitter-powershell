param (
    [Parameter(Mandatory)]
    [string]$RuleName,

    [Parameter(Mandatory)]
    [string]$OutFile,

    [string]$CCharSetName,

    [short]$CharSetIndex = 1
)

begin {
    if (!$PSBoundParameters.ContainsKey('CCharSetName')) {
        $CCharSetName = $RuleName
    }
    $parser_c = Get-Item $PSScriptRoot/../src/parser.c -ErrorAction Stop
    $content = Get-Content $parser_c -Raw

    if ($content -cnotmatch "\[(?<symbol>\w+)\]\s*=\s*""$RuleName"",") {
        Write-Error @"
    src/parser.c doesn't contain symbol name for $.$RuleName.
"@ -ErrorAction Stop
    }

    $symbol_name = $MATCHES.symbol
    $character_set_name = "${symbol_name}_character_set_$CharSetIndex"

    if (
        $content -cnotmatch
        "static const TSCharacterRange\s+${character_set_name}\[\]\s*=\s*\{(?<character_ranges>[\s\S]*?)\};"
    ) {
        Write-Error "static const TSCharacterRange ${character_set_name} not found." -ErrorAction Stop
    }
}

end {
    @"
#include "tree_sitter/parser.h"

#ifndef TREE_SITTER_POWERSHELL_$($CCharSetName.ToUpper())_CHARS_H_
#define TREE_SITTER_POWERSHELL_$($CCharSetName.ToUpper())_CHARS_H_

static const TSCharacterRange $($CCharSetName.ToUpper())_CHARACTER_SET[] = {
    $($MATCHES.character_ranges.Trim())
};

static inline bool is_$($CCharSetName)_char(int32_t ch)
{
  return set_contains($($CCharSetName.ToUpper())_CHARACTER_SET,
      sizeof($($CCharSetName.ToUpper())_CHARACTER_SET) / sizeof($($CCharSetName.ToUpper())_CHARACTER_SET[0]), ch);
}

#endif
"@ > $OutFile

    if (Get-Command clang-format -ErrorAction Ignore) {
        clang-format -i -style=file $OutFile
    }
}
