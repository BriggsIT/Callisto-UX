# Terminal and Claude

Part of [Callisto](../README.md).

`https://term.example.com` gives you a shell on the server in the browser. `https://term.example.com/?arg=claude` opens Claude Code in `~/homeserver`. Authelia only lets you in with two-factor login, and only over Tailscale or from the trusted desktop (`192.168.0.20`: give it a fixed address in your router; see `authelia/config/configuration.yml`). Every other device on the home network is refused.

How it works: the `terminal` container runs ttyd (a web terminal), and ttyd runs `ssh` to the host as `myserver` with a key of its own. In `~/.ssh/authorized_keys` that key is locked down (`restrict,pty,from=...,command=...`):
- it only works from the terminal's own Docker network (172.16.47.0/24)
- it can't forward anything
- it always runs `terminal/session.sh`.

That script attaches to one of two tmux sessions, `claude` or `shell`, and starts it if it isn't running. The URL's first word picks `claude`; anything else means `shell`. Caddy adds the dashboard's theme as the last word ([dashboard/README.md](../dashboard/README.md#themes)), and the script only accepts the theme names it lists. The sessions run on their own tmux server (`tmux -L bserver`), set up by `tmux.conf` in this folder: a status bar and mouse scrolling, with the theme's colours from `themes/<theme>.tmux`. Your own `tmux` and its config are left alone. Closing the tab only detaches, so the sessions keep running. `sudo` still asks for your password, but that isn't a barrier: `myserver` is in the `docker` group, and anyone in it can get root through Docker without a password. Treat this shell, and Claude in it, as root. The terminal is on a Docker network of its own, `terminal`, shared only with Caddy, so no other container can get round Authelia to reach it. Caddy also sends ttyd a shared secret, but that's no barrier on its own: ttyd hands it to every signed-in browser.

It opens inside the dashboard, in the dashboard theme's colours: Cyberpunk's are the `-t` lines in `compose.yaml`, and for another theme `session.sh` sends the browser its colours before tmux starts. The light themes (Callisto and the keyboard themes: Latte, Garden and Graphite) keep a dark terminal in their own inks and colours, because the programs in it (Claude Code, git, htop) expect one. Every theme's tmux bar starts with a CALLISTO key. tmux's bar is shared, so the last browser to open the terminal sets its colours for all. Text you select with Shift-drag stays Cyberpunk's cyan in every theme. Switching the theme in the dashboard reloads the terminal (unless "Reload open apps when the theme changes" is off in the dashboard's [Settings](../dashboard/README.md#settings)); the sessions carry on. Caddy lets only `https://example.com` put it in a frame. Any other site is refused.

First time, once Authelia is running and the `term` block is in the `Caddyfile`. The commands that make the key and the secrets print nothing secret:

```bash
cd ~/homeserver && git pull
sudo apt install -y tmux
id -u                                                    # must be 1000 (the container's user)
docker network inspect terminal --format '{{range .IPAM.Config}}{{.Subnet}}{{end}}'   # 172.16.47.0/24 (proxy/compose.yaml): the range the SSH rule and from= below allow
sudo ufw status verbose | grep -w 22                     # must include 22/tcp ALLOW IN 172.16.47.0/24 (the SSH rules in system/README.md, "Firewall")
ss -ltn 'sport = :22'                                    # sshd on 0.0.0.0:22 or *:22, not just one address

cd ~/homeserver/terminal
( umask 077
  mkdir -p keys data
  ssh-keygen -q -t ed25519 -N "" -C terminal@myserver -f keys/id_ed25519
  pw=$(openssl rand -hex 32)
  printf 'TTYD_CREDENTIAL=caddy:%s\n' "$pw" > .env
  printf '\nTERMINAL_AUTH=%s\n' "$(printf 'caddy:%s' "$pw" | base64 -w0)" >> ../proxy/.env )
echo "host.docker.internal $(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)" > data/known_hosts
echo "restrict,pty,from=\"172.16.47.0/24\",command=\"$HOME/homeserver/terminal/session.sh\" $(cat keys/id_ed25519.pub)" >> ~/.ssh/authorized_keys
docker compose up -d --build
cd ~/homeserver/proxy && docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && docker compose up -d --force-recreate   # Caddy picks up TERMINAL_AUTH and the term block
```

Run that block once. Running it again makes a second key and a second secret.

Check it works:

```bash
# Key, host key and forced command, without a browser. Expect "open terminal failed: not a terminal"
# (it reached session.sh; tmux just has no screen). "Host key verification failed" = data/known_hosts;
# "Permission denied (publickey)" = the authorized_keys line or the from= range.
docker exec terminal ssh -i /keys/id_ed25519 -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/data/known_hosts -- "$USER@host.docker.internal"
# Without Caddy's credential ttyd refuses. Expect "401 Unauthorized".
docker exec caddy wget -qO- http://terminal:7681/
# Any other container can't reach it at all (only Caddy shares the terminal network). Expect "exit 4" (no such name; Authelia's GNU wget prints nothing with -q). "exit 6" means it reached ttyd.
docker exec authelia wget -qO- -T 3 http://terminal:7681/; echo "exit $?"
```

Then, from the phone on Tailscale, open `https://term.example.com`. You should get the two-factor prompt, then a shell. Close the tab and open it again: you're back in the same session. The Claude tile opens Claude. From the trusted desktop it works too; from any other device on the home network (e.g. the phone on Wi-Fi with Tailscale off), Authelia should refuse. Opened from the dashboard, Terminal and Claude should load inside it: dark, with the theme's tmux bar at the bottom (its CALLISTO key at the left, in the theme's colours; cyan in Cyberpunk). The mouse wheel scrolls back through the output.

Day to day:
- **tmux:** the browser's sessions are on their own tmux server, so add `-L bserver` to every tmux command for them.
  - From an SSH session (say, on the desktop): `tmux -L bserver attach -t claude` (or `-t shell`). `tmux -L bserver ls` lists them. "no server running" means the browser hasn't opened one since the last reboot.
  - Scroll back with the mouse wheel. Scroll to the bottom or press `q` to leave. From the keyboard: `Ctrl-b [`, then PgUp/PgDn. In Claude, the wheel may scroll Claude's own view instead.
  - Copy: hold Shift while you drag (Option on a Mac). The selection goes straight to your clipboard and a ✂ flashes. A plain drag selects inside tmux or Claude but never reaches your clipboard.
  - Paste: `Ctrl+Shift+V` (`Cmd+V` on a Mac), or hold Shift while you right-click (Option on a Mac) and choose **Paste**. A plain right-click opens tmux's own menu, and a paste then goes to that menu. Plain `Ctrl+V` doesn't paste (in nano it moves down a page).
  - New line in Claude: `Ctrl+J`. Shift+Enter sends a plain Enter here.
  - `Ctrl-b d` detaches (closing the tab does the same). `Ctrl-b c` opens another window. To switch, click its name in the status bar or press `Ctrl-b 1`, `Ctrl-b 2`.
  - End a session: `tmux -L bserver kill-session -t claude` (or `-t shell`).
  - After editing `tmux.conf`: `tmux -L bserver source-file ~/homeserver/terminal/tmux.conf` (tmux only reads it when its server starts). `themes/<theme>.tmux` is read each time a browser opens the terminal.
- **Look:** change the `-t` lines in `compose.yaml` (font, size, Cyberpunk's colours), then run `docker compose up -d` in `terminal/`. The other themes' colours are in `session.sh` (the terminal's, applied on the next reload) and `themes/` (tmux's bar). For a smaller font on a phone in a new tab, add `fontSize=13` to the address: `https://term.example.com/?fontSize=13` or `?arg=claude&fontSize=13`.
- **Update ttyd/ssh** (Alpine security fixes): `cd ~/homeserver/terminal && docker compose build --no-cache && docker compose up -d`. A plain `--build` reuses the cached layer and installs nothing new.
- **Add another computer's SSH key** (you; a new laptop, say), so it can log in with `ssh`. On that computer, copy its public key, one line starting `ssh-ed25519`: `Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub | Set-Clipboard` in PowerShell, `pbcopy < ~/.ssh/id_ed25519.pub` on a Mac, or `cat ~/.ssh/id_ed25519.pub` on Linux and copy the line. No such file? `ssh-keygen -t ed25519` makes one. In the browser terminal, run `cat >> ~/.ssh/authorized_keys`, paste the line, press Enter, then `Ctrl+D`. That only adds a line: the others, including the browser terminal's own `restrict,` key, stay as they are. Only ever the `.pub` file: the file without `.pub` is that computer's private key, and it never leaves it. Or add the key to your GitHub account and run `ssh-import-id gh:<your-github-user>` on the server. Then `ssh myserver@192.168.0.10` from that computer logs in; `Permission denied (publickey)` means the line isn't in the file as one whole line.
- **Who logged in:** `journalctl -u ssh | grep 'from 172\.'` lists the browser terminal's logins. `docker logs terminal` shows only errors and warnings.
- **Browser asks for a username and password:** press Cancel and type nothing. Caddy isn't sending the secret. Check `TERMINAL_AUTH` is set without printing it: `grep -c '^TERMINAL_AUTH=.' ~/homeserver/proxy/.env` should print `1`. Then recreate Caddy as above. If something was typed, the browser keeps sending it and Authelia refuses the site until that site's data is cleared in the browser.
- **Refused from the phone too:** run `docker logs authelia 2>&1 | grep term.example.com | tail -3` and look at `remote_ip`. If it's a `172.x` address, not `100.x`, Tailscale is rewriting tailnet addresses on their way into Docker. Fix: `sudo tailscale set --snat-subnet-routes=false`. That's safe here, because the only advertised route is the server itself.
- **Turn it off in an emergency:** `sed -i '/terminal@myserver$/d' ~/.ssh/authorized_keys` makes the key useless. Then run `docker compose down` in `terminal/`.
- Don't run `docker compose config`, `docker inspect terminal`, `docker top terminal`, `docker ps --no-trunc`, or `ps aux`/`htop` on the host where others can see (or ask Claude to): ttyd gets the credential on its command line, so all of them print it.
