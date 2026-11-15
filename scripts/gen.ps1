#!/usr/bin/env -S pwsh -noprofile -nologo

& $PSScriptRoot/generate-charset.ps1 -RuleName variable_name -OutFile $PSScriptRoot/../src/variable_name_chars.h
& $PSScriptRoot/generate-charset.ps1 -RuleName identifier -OutFile $PSScriptRoot/../src/identifier_starter_chars.h -CharSetIndex 1 -CCharSetName identifier_starter
& $PSScriptRoot/generate-charset.ps1 -RuleName identifier -OutFile $PSScriptRoot/../src/identifier_chars.h -CharSetIndex 2
