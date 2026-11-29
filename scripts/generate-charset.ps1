param (
    [Parameter(Mandatory, ParameterSetName = 'FromRuleName')]
    [string]$RuleName,

    [Parameter(Mandatory, ParameterSetName = 'FromSetName')]
    [string]$SetName,

    [Parameter(Mandatory)]
    [string]$OutFile,

    [Parameter(ParameterSetName = 'FromRuleName')]
    [Parameter(Mandatory, ParameterSetName = 'FromSetName')]
    [string]$CCharSetName,

    [Parameter(ParameterSetName = 'FromRuleName')]
    [short]$CharSetIndex = 1
)

begin {
    $parser_c = Get-Item $PSScriptRoot/../src/parser.c -ErrorAction Stop
    $content = Get-Content $parser_c -Raw

    switch ($PSCmdlet.ParameterSetName) {
        FromRuleName {
            if (!$PSBoundParameters.ContainsKey('CCharSetName')) {
                $CCharSetName = $RuleName
            }
            if ($content -cnotmatch "\[(?<symbol>\w+)\]\s*=\s*""$RuleName"",") {
                Write-Error " src/parser.c doesn't contain symbol name for $.$RuleName." -ErrorAction Stop
            }

            $symbol_name = $MATCHES.symbol
            $character_set_name = "${symbol_name}_character_set_$CharSetIndex"

        }

        FromSetName {
            $character_set_name = $SetName
        }
    }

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

static inline size_t consume_$($CCharSetName)_chars(TSLexer* lexer)
{
    size_t count = 0;

    while(!lexer->eof(lexer) && is_$($CCharSetName)_char(lexer->lookahead)) {
        lexer->advance(lexer, false);
        count++;
    }

    return count;
}

static inline size_t consume_$($CCharSetName)_chars_to_buf(TSLexer* lexer, char* buf, size_t max)
{
    size_t count = 0;

    while(!lexer->eof(lexer) && is_$($CCharSetName)_char(lexer->lookahead)) {
        if (count < max) {
            buf[count] = (char)lexer->lookahead;
        }
        lexer->advance(lexer, false);
        count++;
    }

    return count;
}

static inline size_t skip_$($CCharSetName)_chars(TSLexer* lexer)
{
    size_t count = 0;

    while(!lexer->eof(lexer) && is_$($CCharSetName)_char(lexer->lookahead)) {
        lexer->advance(lexer, true);
        count++;
    }

    return count;
}

#endif
"@ > $OutFile

    if (Get-Command clang-format -ErrorAction Ignore) {
        clang-format -i -style=file $OutFile
    }
}
