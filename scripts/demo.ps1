<#
.SYNOPSIS
  Deploys Kitty to Stellar testnet and proves the demo scenario on-chain.

.DESCRIPTION
  1. Identities: uses the existing "kitty" key as deployer/organizer, and
     creates + funds kitty-m1..kitty-m5 and kitty-issuer if they don't exist.
  2. Test token: KUSD issued by kitty-issuer, wrapped in a Stellar Asset
     Contract (SAC). Members get a trustline and are topped up to 1,000 KUSD.
  3. Deploys target\wasm32v1-none\release\kitty.wasm with alias "kitty-contract"
     (the CLI does not allow the alias "kitty" because an identity has that name).
  4. Runs the demo: 5 members, 100 KUSD contribution, fees [400,300,200,100,0],
     round 60 s + grace 30 s. Member 1 skips rounds 2 and 3 -> wind-down.
  5. Saves contract IDs and every transaction hash to deployments\testnet.json.

  Safe to re-run:
  * identities, trustlines and the token contract are only created if missing,
  * members are only minted the difference up to 1,000 KUSD,
  * Kitty is only redeployed when the WASM changed (or with -Redeploy),
  * each run creates a NEW circle in the same contract.

  No secret key is ever printed or saved: the script only refers to
  identities by name; the CLI keeps the keys in your user folder.

.PARAMETER Redeploy
  Deploy a fresh Kitty contract even if this exact WASM is already deployed.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\demo.ps1
#>
[CmdletBinding()]
param([switch]$Redeploy)

$ErrorActionPreference = 'Stop'

# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------
$Root        = Split-Path -Parent $PSScriptRoot      # the C:\Kitty folder
$Network     = 'testnet'
$Deployer    = 'kitty'                               # deployer AND organizer
$IssuerName  = 'kitty-issuer'
$MemberNames = @(1..5 | ForEach-Object { "kitty-m$_" })
$AssetCode   = 'KUSD'
$Unit        = [long]10000000                        # SAC tokens use 7 decimals
$Contribution= 100  * $Unit                          # 100 KUSD
$MintTarget  = 1000 * $Unit                          # top members up to 1,000 KUSD
$RoundSecs   = 60
$GraceSecs   = 30
$FeesJson    = '[400,300,200,100,0]'
$WasmPath    = Join-Path $Root 'target\wasm32v1-none\release\kitty.wasm'
$DeployFile  = Join-Path $Root 'deployments\testnet.json'
$KittyAlias  = 'kitty-contract'                    # CLI 30 forbids a contract alias equal to an identity name ("kitty")
$Explorer    = 'https://stellar.expert/explorer/testnet'

# Find the Stellar CLI (on PATH, or the default Windows install folder).
$cmd = Get-Command stellar -ErrorAction SilentlyContinue
if ($cmd) { $Stellar = $cmd.Source }
else      { $Stellar = 'C:\Program Files (x86)\Stellar CLI\stellar.exe' }
if (-not (Test-Path $Stellar)) { throw "Stellar CLI not found. Install it or add it to PATH." }

# Every transaction sent in this run: @{ step = ...; hash = ... }
$Txs = New-Object System.Collections.ArrayList

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

# Quote one argument for the Windows command line (so JSON like
# ["G...","G..."] reaches the CLI with its double quotes intact).
function Format-Arg([string]$a) {
    if ($a -ne '' -and $a -notmatch '[\s"]') { return $a }
    $escaped = $a -replace '(\\*)"', '$1$1\"'
    $escaped = $escaped -replace '(\\+)$', '$1$1'
    return '"' + $escaped + '"'
}

# Run the Stellar CLI. Returns stdout (the result), stderr (the log) and the
# transaction hash if one was signed. Throws on failure unless -AllowFail.
function Invoke-Stellar([string[]]$Arguments, [switch]$AllowFail) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $Stellar
    $psi.Arguments = ($Arguments | ForEach-Object { Format-Arg $_ }) -join ' '
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
    $p = [System.Diagnostics.Process]::Start($psi)
    $outTask = $p.StandardOutput.ReadToEndAsync()
    $err = $p.StandardError.ReadToEnd()
    $p.WaitForExit()
    $out = $outTask.Result

    $hash = $null
    $m = [regex]::Matches($err, 'Signing transaction: ([0-9a-f]{64})')
    if ($m.Count -gt 0) { $hash = $m[$m.Count - 1].Groups[1].Value }

    $r = [pscustomobject]@{ Out = $out.Trim(); Err = $err; Code = $p.ExitCode; Hash = $hash }
    if ($r.Code -ne 0 -and -not $AllowFail) {
        $errLines = ($err -split "`n" | Where-Object { $_ -match 'error|Error' }) -join "`n"
        throw "stellar $($Arguments[0..2] -join ' ') failed (exit $($r.Code)):`n$errLines"
    }
    return $r
}

# Remember a transaction hash and print it.
function Add-Tx([string]$Step, $Result) {
    if ($Result.Hash) {
        [void]$Txs.Add([ordered]@{ step = $Step; hash = $Result.Hash })
        Write-Host ("    tx {0,-34} {1}" -f $Step, $Result.Hash) -ForegroundColor DarkGray
    }
}

function Get-Address([string]$Name) {
    return (Invoke-Stellar @('keys', 'address', $Name)).Out
}

# Call a Kitty contract function. -View = read-only simulation, no transaction.
function Invoke-Kitty([string]$Source, [string]$Fn, [string[]]$FnArgs = @(), [switch]$View, [switch]$AllowFail) {
    $a = @('contract', 'invoke', '--id', $script:KittyId, '--source-account', $Source,
           '--network', $Network)
    if ($View) { $a += @('--send', 'no') }
    $a += @('--', $Fn) + $FnArgs
    return Invoke-Stellar $a -AllowFail:$AllowFail
}

function Get-Circle {
    $r = Invoke-Kitty $Deployer 'get_circle' @('--circle_id', "$script:CircleId") -View
    return $r.Out | ConvertFrom-Json
}

function Get-Coverage {
    $r = Invoke-Kitty $Deployer 'coverage_bps' @('--circle_id', "$script:CircleId") -View
    return [int]$r.Out
}

# KUSD balance in stroops, or $null if the account has no KUSD trustline.
function Get-KusdBalance([string]$Address) {
    $r = Invoke-Stellar @('contract', 'invoke', '--id', $script:TokenId, '--source-account', $Deployer,
                          '--network', $Network, '--send', 'no', '--', 'balance', '--id', $Address) -AllowFail
    if ($r.Code -ne 0) { return $null }
    return [long]($r.Out.Trim('"'))
}

# 1234567890 stroops -> "123.456789 KUSD"
function Format-Kusd($Stroops) {
    $v = [decimal]$Stroops / [decimal]$Unit
    return ('{0} KUSD' -f $v.ToString('0.#######', [Globalization.CultureInfo]::InvariantCulture))
}

function Write-Step([string]$Text) { Write-Host "`n== $Text" -ForegroundColor Cyan }

function Write-Check([string]$Label, $Actual, $Expected) {
    if ("$Actual" -eq "$Expected") { Write-Host ("   [ok]   {0}: {1}" -f $Label, $Actual) -ForegroundColor Green }
    else { Write-Host ("   [DIFF] {0}: {1} (expected {2})" -f $Label, $Actual, $Expected) -ForegroundColor Yellow
           $script:AllChecksOk = $false }
}
$AllChecksOk = $true

# Wait until the current round + grace period has passed (ledger time is
# close to wall-clock time; add a few seconds of margin).
function Wait-Deadline {
    $c = Get-Circle
    $deadline = [long]$c.round_start + $RoundSecs + $GraceSecs + 6
    while ($true) {
        $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        $left = $deadline - $now
        if ($left -le 0) { break }
        Write-Host ("   waiting for round + grace period: {0,3}s left " -f $left) -NoNewline
        Write-Host "`r" -NoNewline
        Start-Sleep -Seconds ([Math]::Min(10, $left))
    }
    Write-Host '   deadline passed.                                '
}

# Settle, retrying a few times if the ledger clock is still a little behind.
function Invoke-Settle([string]$Step) {
    for ($i = 1; $i -le 6; $i++) {
        $r = Invoke-Kitty $Deployer 'settle' @('--circle_id', "$script:CircleId") -AllowFail
        if ($r.Code -eq 0) { Add-Tx $Step $r; return }
        if ($r.Err -match '#14') {   # Error::TooEarly
            Write-Host '   ledger clock not past the deadline yet, retrying in 10s...'
            Start-Sleep -Seconds 10
            continue
        }
        throw "settle failed:`n$($r.Err)"
    }
    throw 'settle kept failing with TooEarly'
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
$started = Get-Date
$previous = $null
if (Test-Path $DeployFile) { $previous = Get-Content $DeployFile -Raw | ConvertFrom-Json }

# ---- 1. Identities --------------------------------------------------------
Write-Step '1. Identities'
$existing = @((Invoke-Stellar @('keys', 'ls')).Out -split "`r?`n" | ForEach-Object { $_.Trim() })
if ($existing -notcontains $Deployer) { throw "Identity '$Deployer' not found. Create it first." }

foreach ($name in @($IssuerName) + $MemberNames) {
    if ($existing -contains $name) {
        # Already exists: make sure it is funded (friendbot is a no-op if it is).
        [void](Invoke-Stellar @('keys', 'fund', $name, '--network', $Network))
        Write-Host "   $name exists (funded)"
    } else {
        [void](Invoke-Stellar @('keys', 'generate', $name, '--network', $Network, '--fund'))
        Write-Host "   $name created and funded"
    }
}
[void](Invoke-Stellar @('keys', 'fund', $Deployer, '--network', $Network))

$DeployerAddr = Get-Address $Deployer
$IssuerAddr   = Get-Address $IssuerName
$MemberAddrs  = @($MemberNames | ForEach-Object { Get-Address $_ })
Write-Host "   deployer/organizer $Deployer = $DeployerAddr"
Write-Host "   issuer $IssuerName = $IssuerAddr"
for ($i = 0; $i -lt 5; $i++) { Write-Host "   member $($i+1) $($MemberNames[$i]) = $($MemberAddrs[$i])" }

# ---- 2. Test token ---------------------------------------------------------
Write-Step "2. Test token $AssetCode"
$Asset = "${AssetCode}:$IssuerAddr"
$TokenId = (Invoke-Stellar @('contract', 'id', 'asset', '--asset', $Asset, '--network', $Network)).Out
$tokenDeployTx = $null
if ($previous -and $previous.token -and $previous.token.contract_id -eq $TokenId) {
    $tokenDeployTx = $previous.token.deploy_tx
}

# Is the SAC already deployed? (A read-only call fails if it isn't.)
$probe = Invoke-Stellar @('contract', 'invoke', '--id', $TokenId, '--source-account', $Deployer,
                          '--network', $Network, '--send', 'no', '--', 'decimals') -AllowFail
if ($probe.Code -eq 0) {
    Write-Host "   token contract already deployed: $TokenId (decimals $($probe.Out))"
} else {
    $r = Invoke-Stellar @('contract', 'asset', 'deploy', '--asset', $Asset, '--source-account', $IssuerName,
                          '--network', $Network, '--alias', 'kusd')
    Add-Tx 'token: deploy SAC' $r
    $tokenDeployTx = $r.Hash
    Write-Host "   token contract deployed: $TokenId"
}

$StartBalances = @{}
for ($i = 0; $i -lt 5; $i++) {
    $name = $MemberNames[$i]; $addr = $MemberAddrs[$i]
    $bal = Get-KusdBalance $addr
    if ($null -eq $bal) {
        $r = Invoke-Stellar @('tx', 'new', 'change-trust', '--source-account', $name, '--line', $Asset,
                              '--network', $Network)
        Add-Tx "trustline: $name" $r
        $bal = [long]0
    }
    if ($bal -lt $MintTarget) {
        $amount = $MintTarget - $bal
        $r = Invoke-Stellar @('contract', 'invoke', '--id', $TokenId, '--source-account', $IssuerName,
                              '--network', $Network, '--', 'mint', '--to', $addr, '--amount', "$amount")
        Add-Tx "mint: $name" $r
        $bal = $MintTarget
    }
    $StartBalances[$i] = $bal
    Write-Host "   $name balance: $(Format-Kusd $bal)"
}

# ---- 3. Kitty contract -----------------------------------------------------
Write-Step '3. Kitty contract'
if (-not (Test-Path $WasmPath)) { throw "WASM not found at $WasmPath. Run 'stellar contract build' first." }
$WasmHash = (Get-FileHash $WasmPath -Algorithm SHA256).Hash.ToLower()
$KittyId = $null
$kittyDeployTx = $null
if (-not $Redeploy -and $previous -and $previous.kitty -and $previous.kitty.wasm_hash -eq $WasmHash) {
    $KittyId = $previous.kitty.contract_id
    $kittyDeployTx = $previous.kitty.deploy_tx
    Write-Host "   this exact WASM is already deployed: $KittyId (reusing; pass -Redeploy for a fresh one)"
} else {
    $r = Invoke-Stellar @('contract', 'deploy', '--wasm', $WasmPath, '--source-account', $Deployer,
                          '--network', $Network, '--alias', $KittyAlias)
    Add-Tx 'kitty: deploy' $r
    $KittyId = ($r.Out -split "`r?`n")[-1].Trim()
    $kittyDeployTx = $r.Hash
    Write-Host "   deployed: $KittyId"

    # Save the new contract right away, so a failure later in the demo can't
    # lose it (the next run will then reuse it instead of deploying again).
    if (-not $previous) { $previous = [pscustomobject]@{ network = $Network } }
    $previous | Add-Member -Force -NotePropertyName kitty -NotePropertyValue ([pscustomobject][ordered]@{
        alias = $KittyAlias; contract_id = $KittyId; wasm_hash = $WasmHash; deploy_tx = $kittyDeployTx })
    New-Item -ItemType Directory -Force (Split-Path $DeployFile) | Out-Null
    [System.IO.File]::WriteAllText($DeployFile, ($previous | ConvertTo-Json -Depth 8),
                                   (New-Object System.Text.UTF8Encoding($false)))
}

# ---- 4. Demo scenario ------------------------------------------------------
Write-Step '4. Demo: create circle and join'
$membersJson = '[' + (($MemberAddrs | ForEach-Object { '"' + $_ + '"' }) -join ',') + ']'
$r = Invoke-Kitty $Deployer 'create_circle' @(
    '--organizer', $DeployerAddr, '--token', $TokenId, '--contribution', "$Contribution",
    '--members', $membersJson, '--round_secs', "$RoundSecs", '--grace_secs', "$GraceSecs",
    '--turn_fee_bps', $FeesJson)
Add-Tx 'create_circle' $r
$CircleId = [int]($r.Out.Trim('"'))
Write-Host "   circle id: $CircleId"

for ($i = 0; $i -lt 5; $i++) {
    $r = Invoke-Kitty $MemberNames[$i] 'join' @('--circle_id', "$CircleId", '--member', $MemberAddrs[$i])
    Add-Tx "join: member $($i+1)" $r
}
$c = Get-Circle
Write-Host "   status: $($c.status)"

# Round 1: everyone pays.
Write-Step 'Round 1: all 5 pay'
for ($i = 0; $i -lt 5; $i++) {
    $r = Invoke-Kitty $MemberNames[$i] 'contribute' @('--circle_id', "$CircleId", '--member', $MemberAddrs[$i])
    Add-Tx "round 1: contribute m$($i+1)" $r
}
Invoke-Settle 'round 1: settle'
$c = Get-Circle
$r1Payout = [long]$c.members[0].total_received
$r1Pool   = [long]$c.pool
$r1Cov    = Get-Coverage
Write-Check 'member 1 payout' (Format-Kusd $r1Payout) (Format-Kusd (480 * $Unit))
Write-Check 'pool' (Format-Kusd $r1Pool) (Format-Kusd (20 * $Unit))
Write-Check 'coverage_bps' $r1Cov 3000

# Round 2: member 1 skips.
Write-Step 'Round 2: members 2-5 pay, member 1 does not'
for ($i = 1; $i -lt 5; $i++) {
    $r = Invoke-Kitty $MemberNames[$i] 'contribute' @('--circle_id', "$CircleId", '--member', $MemberAddrs[$i])
    Add-Tx "round 2: contribute m$($i+1)" $r
}
Wait-Deadline
Invoke-Settle 'round 2: settle'
$c = Get-Circle
$r2Payout = [long]$c.members[1].total_received
$r2Pool   = [long]$c.pool
$r2Cov    = Get-Coverage
Write-Check 'member 1 deposit after cover' (Format-Kusd ([long]$c.members[0].deposit)) (Format-Kusd 0)
Write-Check 'member 2 payout' (Format-Kusd $r2Payout) (Format-Kusd (485 * $Unit))
Write-Check 'pool' (Format-Kusd $r2Pool) (Format-Kusd (35 * $Unit))
Write-Check 'coverage_bps' $r2Cov 2250

# Round 3: member 1 skips again -> not coverable -> wind down.
Write-Step 'Round 3: members 2-5 pay, member 1 does not'
for ($i = 1; $i -lt 5; $i++) {
    $r = Invoke-Kitty $MemberNames[$i] 'contribute' @('--circle_id', "$CircleId", '--member', $MemberAddrs[$i])
    Add-Tx "round 3: contribute m$($i+1)" $r
}
Wait-Deadline
Invoke-Settle 'round 3: settle (wind-down)'
$c = Get-Circle
Write-Check 'status' $c.status 'WoundDown'
Write-Check 'circle balance' (Format-Kusd ([long]$c.balance)) (Format-Kusd 0)

# Final balances. Expected change per member for this run, in stroops:
# m1 +280, m2 +85; m3..m5 paid 400 and share 835 pro-rata (dust to the last).
$share = [long][Math]::Floor((835 * $Unit) * 400 / 1200)
# (Each item is in parentheses: in PowerShell the comma binds tighter than *,
# so "280 * $Unit, 85 * $Unit" would otherwise multiply by an array.)
$expectedDelta = @(
    (280 * $Unit),
    (85 * $Unit),
    (-400 * $Unit + $share),
    (-400 * $Unit + $share),
    (-400 * $Unit + (835 * $Unit - 2 * $share))
)
Write-Step 'Final KUSD balances'
$final = @()
for ($i = 0; $i -lt 5; $i++) {
    $bal = Get-KusdBalance $MemberAddrs[$i]
    $delta = $bal - $StartBalances[$i]
    $final += [ordered]@{
        member = "member $($i+1)"; identity = $MemberNames[$i]; address = $MemberAddrs[$i]
        balance_kusd = ([decimal]$bal / $Unit); change_kusd = ([decimal]$delta / $Unit)
    }
    Write-Host ("   member {0}: {1,-22} (change {2})" -f ($i+1), (Format-Kusd $bal), (Format-Kusd $delta))
    Write-Check "member $($i+1) change" (Format-Kusd $delta) (Format-Kusd $expectedDelta[$i])
}

# ---- 5. Save deployments\testnet.json ---------------------------------------
$out = [ordered]@{
    network    = $Network
    updated_at = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    deployer   = [ordered]@{ identity = $Deployer; address = $DeployerAddr }
    token      = [ordered]@{ code = $AssetCode; issuer = $IssuerAddr; contract_id = $TokenId;
                             decimals = 7; deploy_tx = $tokenDeployTx }
    kitty      = [ordered]@{ alias = $KittyAlias; contract_id = $KittyId; wasm_hash = $WasmHash;
                             deploy_tx = $kittyDeployTx }
    members    = @(for ($i = 0; $i -lt 5; $i++) { [ordered]@{ identity = $MemberNames[$i]; address = $MemberAddrs[$i] } })
    last_demo  = [ordered]@{
        circle_id = $CircleId; contribution_kusd = 100; round_secs = $RoundSecs; grace_secs = $GraceSecs
        turn_fee_bps = @(400, 300, 200, 100, 0)
        round1 = [ordered]@{ member1_payout_kusd = $r1Payout / $Unit; pool_kusd = $r1Pool / $Unit; coverage_bps = $r1Cov }
        round2 = [ordered]@{ member2_payout_kusd = $r2Payout / $Unit; pool_kusd = $r2Pool / $Unit; coverage_bps = $r2Cov }
        round3 = [ordered]@{ status = $c.status }
        final_balances = $final
        all_checks_passed = $AllChecksOk
        transactions = @($Txs)
    }
}
New-Item -ItemType Directory -Force (Split-Path $DeployFile) | Out-Null
$json = $out | ConvertTo-Json -Depth 8
[System.IO.File]::WriteAllText($DeployFile, $json, (New-Object System.Text.UTF8Encoding($false)))

# ---- Summary ---------------------------------------------------------------
$mins = [Math]::Round(((Get-Date) - $started).TotalMinutes, 1)
Write-Step 'Summary'
Write-Host "   Kitty contract : $KittyId"
Write-Host "                    $Explorer/contract/$KittyId"
Write-Host "   KUSD token     : $TokenId"
Write-Host "   Circle id      : $CircleId  (final status: $($c.status))"
Write-Host "   Round 1        : member 1 got $(Format-Kusd $r1Payout), pool $(Format-Kusd $r1Pool), coverage $r1Cov bps"
Write-Host "   Round 2        : member 2 got $(Format-Kusd $r2Payout), pool $(Format-Kusd $r2Pool), coverage $r2Cov bps"
Write-Host "   Round 3        : member 1 missed again, not coverable -> wound down"
Write-Host "   Transactions   : $($Txs.Count) sent, saved to deployments\testnet.json ($mins min)"
if ($AllChecksOk) { Write-Host '   All checks matched the expected demo numbers.' -ForegroundColor Green }
else { Write-Host '   Some values differed from the expected demo numbers (see [DIFF] above).' -ForegroundColor Yellow }
