#!/usr/bin/env -S pwsh -noprofile -nologo

param (
    [switch]$wasm
)

begin {
    $null = Get-Command tree-sitter -ErrorAction Stop
}

end {
    tree-sitter generate
    ./scripts/generate-variable-name-chars.ps1

    if ($wasm) {
        tree-sitter build --wasm
    } else {
        tree-sitter build
    }
}
