# Superseded: private Radmin demo

Client phones require the [HTTPS phone demo](phone-demo-2026-11-08.md). Do not run the client forwarding setup below; retain its cleanup instructions for any rules already created.

Both Windows PCs install Radmin VPN and join the same private network. No Radmin Server/remote desktop is needed. Keep the host laptop awake and Docker running. Host Radmin IPv4 observed November8: `26.139.206.60`; recheck it if the adapter changes.

The client forwards its loopback3000/8080 to the host's matching web ports. Existing localhost API, CORS, Sanctum and cookie settings are preserved; no build, migration, key change or weaker HTTPS rule is needed. App access retains ordinary role permissions and can perform permitted writes; it is not a read-only mirror. Use synthetic demo accounts/files only.

## Host laptop: Administrator PowerShell

```powershell
Set-Location 'C:\Users\Pain\Desktop\work\checkupino'
docker compose --project-name checkupino --file docker-compose.yml start db redis app nginx
if ($LASTEXITCODE -ne 0) { throw 'Backend recovery failed.' }
New-NetFirewallRule -Name 'Checkupino-Radmin-Demo' -DisplayName 'Checkupino Radmin demo' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000,8080 -LocalAddress 26.139.206.60 -InterfaceAlias 'Radmin VPN' -RemoteAddress 26.0.0.0/8 -Profile Any
curl.exe --fail --max-time 15 http://localhost:8080/up
curl.exe --fail --max-time 15 http://localhost:3000/healthz
```

Run once; if the named firewall rule already exists, inspect it rather than creating duplicates. The rule allows only the two web ports on the Radmin interface/address, not database or storage ports. Do not disable the firewall. It admits members reaching the host through that private VPN; keep network membership private.

## Client PC: Administrator PowerShell

```powershell
if (Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 3000,8080 }) { throw 'Ports 3000/8080 are occupied; stop here.' }
Start-Service iphlpsvc
foreach ($p in 3000,8080) {
    netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=$p connectaddress=26.139.206.60 connectport=$p
    if ($LASTEXITCODE -ne 0) { throw 'IPv4 forwarding failed.' }
    netsh interface portproxy add v6tov4 listenaddress=::1 listenport=$p connectaddress=26.139.206.60 connectport=$p
    if ($LASTEXITCODE -ne 0) { throw 'IPv6 forwarding failed.' }
}
curl.exe --fail --max-time 15 http://localhost:8080/up
curl.exe --fail --max-time 15 http://localhost:3000/healthz
```

Then open `http://localhost:3000/panel` on the client, not the Radmin IP. Test ordinary sign-in, navigation, one authorized image and logout. Both curl responses and browser login must pass before claiming remote acceptance. Local source configuration was inspected; client connectivity/login has not been tested yet. An occupied client port or existing portproxy rule must be resolved without overwriting another service. Partial setup can be removed with the exact cleanup below.

## Cleanup

Client Administrator PowerShell:

```powershell
foreach ($p in 3000,8080) {
    netsh interface portproxy delete v4tov4 listenaddress=127.0.0.1 listenport=$p
    netsh interface portproxy delete v6tov4 listenaddress=::1 listenport=$p
}
```

Host Administrator PowerShell:

```powershell
Remove-NetFirewallRule -Name 'Checkupino-Radmin-Demo'
```

Only remove rules created by this setup. These client proxies persist until removed; leaving/rejoining Radmin is independent. No host service shutdown is necessary. Recommendation activation and all existing worker/data guardrails remain unchanged.

References: [Microsoft portproxy](https://learn.microsoft.com/windows-server/networking/technologies/netsh/netsh-interface-portproxy), [Radmin setup](https://www.radmin-vpn.com/help/).
