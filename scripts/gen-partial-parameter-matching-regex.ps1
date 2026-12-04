#!/usr/bin/env -S pwsh -noprofile -nologo

param (
    [Parameter(Mandatory)]
    [string]$full,
    [Parameter(Mandatory)]
    [string]$mininal
)

$ret = @($full)

$s = $full

while ($s.Length -gt $mininal.Length) {
    $s = $s.Substring(0, $s.Length - 1)
    $ret += $s
}

[array]::Reverse($ret)

return "($($ret -join '|'))"
