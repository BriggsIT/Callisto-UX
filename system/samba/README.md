# Samba: the Windows share for films

Part of [Callisto](../../README.md), in [host config](../README.md).

`\\192.168.0.10\media` is a Windows network share of `/mnt/media/library`, the folder [Jellyfin](../../jellyfin/README.md) plays from. It's how films get from a Windows PC (or any SMB 3 client) to the server. `smb.conf` goes to `/etc/samba/smb.conf`.

- **One share, one account.** The share's own user, `rips`, with its own password (not your Linux password). Files land as `myserver` (`force user`), `-rw-r--r--`, so Jellyfin and Files can read them. Jellyfin and Files only ever read the library: this share is the only way in.
- **Who can connect:** the home network (`192.168.0.0/24`) and Tailscale (`100.64.0.0/10`, and its IPv6 range), twice over: Samba's `hosts allow` and two `ufw` rules on port 445. Everyone else is refused, Docker's networks included. If you share the server over Tailscale ([zomboid/README.md](../../zomboid/README.md), "Sharing with friends"), their devices have Tailscale addresses too: only the tailnet policy keeps them off port 445, as it does for Jellyfin.
- **SMB 3 only, signed and encrypted.** Every connection is signed and encrypted (Windows 11 Pro requires signing; Home doesn't, but gets it anyway). No guest access, no anonymous share list, no printers, no NetBIOS: only port 445 listens.
- **Only while the media filesystem is mounted.** The share's folder is inside `/mnt/media` ([system/README.md](../README.md#media-filesystem-mntmedia)). If that isn't mounted, the folder doesn't exist and Windows gets an error, so nothing can be copied onto the bare SSD.
- **Why on the host, not in a container:** port 445 stays under `ufw` (Docker-published ports bypass it), Ubuntu's security updates reach Samba through unattended-upgrades, and a Samba container would need root and capabilities to switch users.
- **Not backed up:** the rips (Jellyfin's README says what that means) and Samba's password database. After a rebuild, redo the `useradd` and `smbpasswd` lines below.

## First time (you: sudo asks for your password)

After the media filesystem ([system/README.md](../README.md#media-filesystem-mntmedia)):

```bash
sudo apt install -y samba smbclient
testparm -s ~/homeserver/system/samba/smb.conf >/dev/null && sudo install -o root -g root -m 644 ~/homeserver/system/samba/smb.conf /etc/samba/smb.conf && sudo systemctl restart smbd   # restarts only if testparm is happy ("Loaded services file OK.", no errors)
getent passwd rips || sudo useradd --system --no-create-home --shell /usr/sbin/nologin rips   # a Linux account with no login, for Samba to map to
sudo smbpasswd -a rips      # a new random 24+ character password from your password manager (not the vault on myserver)
sudo ufw allow in on eno1 from 192.168.0.0/24 to any port 445 proto tcp comment 'Samba: home network'
sudo ufw allow in on tailscale0 to any port 445 proto tcp comment 'Samba: Tailscale'
sudo ufw status | grep 445                                                 # the two rules
```

For the few seconds between `apt install` and the restart, Ubuntu's sample config runs, but there's no account and no `ufw` rule yet. Ubuntu keeps its sample at `/usr/share/samba/smb.conf`; on a Samba upgrade, apt keeps your file (it may ask: keep the installed version).

`ufw` keeps its rules in files of its own, so the two commands above are the record, like the Tailscale `set` lines in [system/README.md](../README.md). Don't use Ubuntu's "Samba" `ufw` profile: it also opens 137-139. The `tailscale0` rule is a safety net: Tailscale accepts tailnet traffic before `ufw` sees it, so on that side the tailnet policy is the real firewall.

## On a Windows PC (you)

If the PC runs a VPN app, turn on its local network option (Mullvad calls it Local Network Sharing), or the share can't be reached while the VPN is on.

1. File Explorer → **This PC** → **Map network drive**. Folder `\\192.168.0.10\media`, tick **Connect using different credentials**, then user `rips` and the password, and tick **Remember my credentials**.
2. Copy a film into `films`, each in its own folder (naming: [jellyfin/README.md](../../jellyfin/README.md), "Adding films"). Explorer is fine. For a big batch, robocopy carries on after a dropped connection:
   ```powershell
   robocopy "D:\Rips\Film (2019)" "\\192.168.0.10\media\films\Film (2019)" /J /R:3 /W:10
   ```
   Expect about 110 MB/s over gigabit: a 30 GB rip takes about 5 minutes.
3. Keep each file on the PC until it plays in Jellyfin.

## Day to day

- **Who's connected:** `sudo smbstatus`.
- **Sign-ins and refusals:** `sudo grep -E 'Auth|Denied' /var/log/samba/log.smbd`.
- **Change the password:** `sudo smbpasswd rips`, then on Windows, Credential Manager → Windows Credentials → `192.168.0.10` → Edit.
- **Change `smb.conf`:** check, then install and restart (the command is at the top of the file).
- **"The network path was not found" on Windows:** the media filesystem isn't mounted (`findmnt /mnt/media`), or `smbd` is stopped (`systemctl status smbd`).

## Check it works

On the server (without Stremio, run the last line as `docker run --rm curlimages/curl ...` in place of `docker exec stremio-server curl ...`, as in [system/README.md](../README.md#firewall-ufw)):

```bash
testparm -s >/dev/null                                         # no errors
testparm -s 2>/dev/null | grep -i 'hosts allow'                # the three ranges: Samba loaded them
systemctl is-active smbd nmbd                                  # active, then inactive (no NetBIOS)
ss -tln | grep -E ':(139|445)\b'                               # only 445
smbclient -N -L //127.0.0.1                                    # refused: no anonymous list
docker exec stremio-server curl -s -m 5 -o /dev/null -w 'connect %{time_connect}\n' telnet://192.168.0.10:445; echo "exit $?"   # connect 0.000000, exit 28: ufw keeps containers off 445 (a connect time above 0 means it got through)
```

`hosts allow` can't be tested from the server itself: Samba always lets `127.0.0.1` in, and a connection to any of the server's other addresses (`172.17.0.1` included) comes from `192.168.0.10`, which is allowed, so it reaches the password check (`NT_STATUS_LOGON_FAILURE`). Samba shows the address it saw at log level 3: `sudo smbcontrol smbd debug 3`, connect, `sudo grep -E '(Allowed|Denied) connection from' /var/log/samba/log.smbd | tail -3`, then `sudo smbcontrol smbd debug 1`. It refuses anything outside the list as the connection opens, before any password (Samba's `smbd_add_connection`).

Expect `Allowed connection from 192.168.0.10` (the server's own LAN address). The container check prints `connect 0.000000` when it's blocked.

On the PC (PowerShell), with the drive mapped:

- `Get-SmbConnection -ServerName 192.168.0.10 | Format-List Dialect, Encrypted, Signed` shows `3.1.1`, `True`, `True`.
- After copying a file: on the server, `ls -l /mnt/media/library/films/<folder>` shows it as `-rw-r--r-- myserver myserver`.

From a friend's device, once myserver is shared: `Test-NetConnection 100.x.y.z -Port 445` fails ([zomboid/README.md](../../zomboid/README.md), "Check it works").

## Risks

- A future Windows release will turn NTLM off by default (Microsoft has said so, no date yet). A standalone Samba like this one signs in with NTLMv2, so then NTLM will need turning back on for this server by policy.
