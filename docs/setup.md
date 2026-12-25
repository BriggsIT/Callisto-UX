# Setting up, step by step

[Back to Callisto](../README.md).

## From a blank machine

You do Part 1: the steps that need you at the machine, or that come before Claude Code can run. Then Claude Code, on the server, does Part 2 with you. Steps marked **(you)** need you (sudo, passwords, a browser). To rebuild from a backup instead, see "Restoring for real" in [system/backup/README.md](../system/backup/README.md).

Docker is in Part 1, not Part 2: joining the `docker` group needs a fresh login, which would end Claude's session, and Claude runs Node's tests in a Docker container at step 7. Tailscale waits for Part 2: nothing needs it before the host settings.

### Part 1: before Claude (you)

1. **(you) The machine.** "Requirements" in the [README](../README.md#-requirements) lists what it needs (Jellyfin and Stremio need a GPU render node: Graphics, there). In the firmware setup (F10 on an HP), set the three values in `system/bios/apply.sh`: Wake On LAN `Boot to Hard Drive`, S5 Maximum Power Savings `Disable`, After Power Loss `Power On`. Other makes call them something similar.
2. **(you) Ubuntu Server 26.04** on the system SSD. At the storage screen, check the disk: the installer picks the largest one, which may be the media drive, and installing there erases it. Server name and first user `myserver` (uid 1000; another name is fine: Claude writes yours in at step 7; the same name for both is simplest). Install OpenSSH server and import your GitHub key (that turns password login off). Afterwards, if `df -h /` shows much less than the SSD (Ubuntu's guided LVM layout can leave much of the disk unused): `sudo lvextend -r -l +100%FREE /dev/ubuntu-vg/ubuntu-lv`. Reserve the server's address in the router.
3. **(you) Accounts** to have ready:
   - A domain, with its DNS on Cloudflare (the certificates need it). You make its API token at step 10 ("Token" in [proxy/README.md](../proxy/README.md)).
   - A Tailscale account.
   - For Stremio: a Stremio account (its add-ons are your choice).
   - Later, for off-site backups: a storage provider ([system/backup/README.md](../system/backup/README.md) lists some). Until then the backups stay on the server's own drives.
4. **(you) Docker** from Docker's apt repository ("Install using the apt repository" on https://docs.docker.com/engine/install/ubuntu/), then `sudo usermod -aG docker "$USER"`, log out and in again. `docker ps` then works without sudo.
5. **(you) This repo,** into `~/homeserver`: `git clone https://github.com/BriggsIT/Callisto-UX.git ~/homeserver`. If your copy is private (a private fork, say), sign in to GitHub first: `sudo apt install -y gh && gh auth login`, then `gh repo clone` your copy into `~/homeserver`.
6. **(you) Claude Code,** with its official installer (https://code.claude.com/docs/en/setup): `curl -fsSL https://claude.ai/install.sh | bash`. It puts `claude` in `~/.local/bin`, where the browser terminal looks for it later. If `claude --version` then says "not found", log out and in again. It needs a Claude plan that includes Claude Code. You sign in the first time it starts (Part 2): on a server with no browser it shows a link. Open that on your phone or PC, sign in, and paste the code it gives you back into the server.

### What Claude never does

The rules are in [CLAUDE.md](../CLAUDE.md), which Claude Code reads by itself. In short, Claude:

- never opens or prints a secret file, and never asks for a password, token or key in the chat: you type those into files with nano;
- never runs sudo: it gives you the exact lines, waits, then checks;
- never restarts with a config that failed its check, and never improvises a fix when a command's output isn't what the doc expects: it stops and tells you;
- never erases a disk without your go-ahead at that moment;
- never commits or pushes unless you say so.

### Part 2: With Claude

In an SSH window on the server:

```bash
cd ~/homeserver && claude
```

Sign in (step 6), and say yes when it asks whether you trust the folder. Then type:

> Set this server up: follow docs/setup.md, With Claude.

Keep a second SSH window open: that's where you run the lines Claude hands you. If a window closes, `cd ~/homeserver && claude --continue` picks the conversation up again.

The services' "First time" blocks were written for adding each one to a running server. On a new one, everything they pull is already here, and every Docker network comes with Caddy in step 10. So skip, in those blocks: the `git pull`; the Authelia and Caddy restarts after step 11, except the terminal's last line (it hands Caddy its new secret); and the `backup.sh` installs before step 16, which installs it.

7. **Your values.** Claude asks you for every value in "Make it yours" in the [README](../README.md#-make-it-yours): that table is its checklist. It reads some from the machine itself (`ip link` for the network card's MAC, `ls -l /dev/disk/by-id/` for the media drive's by-id name, `id -u`), and asks which services you don't want. It writes them in across the repo, notes the machine itself under "This server" in [docs/plan.md](plan.md#this-server) (make and model from `/sys/class/dmi/id/`, `lscpu`, `free -h`, `lsblk`, and the devices you'll use it from, which it asks you), adds any open items of its own under "Up next" in the README, then greps for every old value in the table's "Here" column, READMEs included, until none of the ones you changed is left. Then it runs every test suite (each README's "Tests" line). Ubuntu Server comes without Node, so Node's tests run in a throwaway container: `docker run --rm -v "$HOME/homeserver:/w:ro" -w /w node:22-alpine node --test dashboard/stats.test.mjs dashboard/keys-crypto.test.mjs dashboard/theme.test.mjs stremio/web/addon-fetch.test.mjs`. Last, **(you)** read its summary of the changes (`git diff --stat` and the values) and say go on. Say commit too if you want later `git pull`s to work: Claude commits the changes here (never pushes) and sets `git config pull.rebase false`, so a pull merges each new release in.
8. **(you) Tailscale** from Tailscale's apt repository (its install page for Ubuntu), then `sudo tailscale up` and sign in with the link it prints. In the admin console, turn key expiry off for this machine.
9. **(you) Host settings,** in [system/README.md](../system/README.md): netplan (step 7 put this machine's network card in its `match: macaddress:`: check it against `ip link` first), IP forwarding, the Tailscale `set` lines (then approve the route), `ufw` (the SSH rules, the `before.rules` lines, then `sudo ufw enable`; the `before.rules` checks need Stremio's container, so they wait for step 18), and Docker's log limits (`daemon.json`, before the first service starts). On an HP, `sudo ~/homeserver/system/bios/apply.sh` then checks the firmware settings from step 1 ([system/README.md](../system/README.md#bios-biosapplysh)).
10. **Proxy:** **(you)** the Cloudflare records and token ([proxy/README.md](../proxy/README.md)), then its "Running it" (**you:** the token into `proxy/.env` with nano). That also makes every Docker network the services join, the terminal's fixed `172.16.47.0/24` included. Then `docker compose up -d` in `whoami/`: `curl -s --resolve test.example.com:443:127.0.0.1 https://test.example.com` prints whoami's `Hostname:` line, and **(you)** the page loads on a home device (if the name doesn't resolve there, see "Home DNS" in [proxy/README.md](../proxy/README.md)).
11. **Single sign-on:** [authelia/README.md](../authelia/README.md), "First time" (**you:** your password hash, and pasting it in with nano). Your own user keeps `groups: ['admins']` from the example (the terminal, Files, Keys, Zomboid and Updates need it).
12. **(you) Host timers:** [Tailscale status](../system/tailscale-status/README.md), [health status](../system/README.md#health-status-for-the-dashboard-health-status), [electricity](../system/energy-status/README.md) and the Updates page's jobs ([system/updates/README.md](../system/updates/README.md), "Install"). The Updates `fstab` line must be mounted before step 13, or Docker makes a root-owned `/run/homeserver-update` and the Updates buttons fail.
13. **Dashboard:** `cd ~/homeserver/dashboard && mkdir -p data && docker compose up -d` ([dashboard/README.md](../dashboard/README.md#running-it)). Then **(you)** "Register two-factor" in [authelia/README.md](../authelia/README.md).
14. **Terminal and Claude:** [terminal/README.md](../terminal/README.md), "First time" (**you:** its two `sudo` lines) and "Check it works", then **(you)** its browser test from the phone. The Claude tile runs the Claude Code from step 6.
15. **Vault:** [vaultwarden/README.md](../vaultwarden/README.md), "First time", then straight away **(you)** steps 1 and 2 (signups are open until then), and 3 and 4.
16. **(you) Backups:** [system/backup/README.md](../system/backup/README.md), steps 1 to 6.
17. **(you) Media drive and the share** (no media drive? skip to step 18; step 19 has the stand-in): the media filesystem ([system/README.md](../system/README.md#media-filesystem-mntmedia), "Set it up again"; part 1 erases the drive, so only for a new or empty one), then [system/samba/README.md](../system/samba/README.md), "First time" (its last check needs Stremio's container: it waits for step 18). Then, until you have an off-site provider, move the backups onto it ("Stopgap until then" in [system/backup/README.md](../system/backup/README.md)).
18. **Stremio** (skip it if you left it out at step 7, but still run the two checks at the end of this step, with the throwaway `curl` container [system/README.md](../system/README.md#firewall-ufw) describes): [stremio/README.md](../stremio/README.md), "First time", step 4 and the browser steps. Then the `before.rules` checks from step 9 ("Containers can't open connections into the tailnet" in [system/README.md](../system/README.md#firewall-ufw)) and Samba's last check (its "Check it works").
19. **Jellyfin:** first the paths FileBrowser masks that nothing has made yet: `mkdir -p ~/storage ~/.config ~/.claude ~/homeserver/files/data ~/homeserver/zomboid/data`, plus the stand-ins for any service you don't run (README, "Make it yours", last row). Then [jellyfin/README.md](../jellyfin/README.md), "First time", steps 6 to 12. Step 6 starts FileBrowser, which won't start until every path it masks exists. Not running Jellyfin? Still start Files: `mkdir -p ~/homeserver/jellyfin/data && touch ~/homeserver/jellyfin/.env && cd ~/homeserver/files && docker compose up -d` (with no media drive, first **(you)** `sudo install -d -o 1000 -g 1000 /mnt/media/library` as its stand-in). Either way, then **(you)** Files' browser checks ([files/README.md](../files/README.md), "Then, in a browser").
20. **Project Zomboid** (skip it if you left it out at step 7): [zomboid/README.md](../zomboid/README.md), "First time", step 5 and the browser steps after it.

After that: choose the off-site provider when you're ready ("Choosing the provider" in [system/backup/README.md](../system/backup/README.md)). Real passwords go in the vault only once off-site backups and a restore test pass.
