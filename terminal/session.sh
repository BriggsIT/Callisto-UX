#!/bin/sh
# Forced command for the browser terminal's SSH key (see ~/.ssh/authorized_keys).
# The URL can only pick one of two tmux sessions: "claude" as the first word, anything else means the shell.
# Caddy adds the dashboard's theme as the last word (proxy/Caddyfile); a name not listed below means Cyberpunk.
# Sessions outlive the browser tab: closing it only detaches.
# They live on their own tmux server (-L bserver) set up by tmux.conf next to this script,
# so the theme always applies and a plain `tmux` (your own config and sessions) is untouched.
set -f # the words come from the URL: never expand * or ?
dir="$(dirname "$0")"
set -- ${SSH_ORIGINAL_COMMAND:-}
session=shell
[ "${1:-}" = claude ] && session=claude
theme=
for theme; do :; done # the last word

# This browser's terminal colours, sent before tmux draws (xterm.js reads them as escape codes):
# background, text, cursor, then black, red, green, yellow, blue, magenta, cyan, white and their bright ones.
colours() {
	printf '\033]11;%s\033\\\033]10;%s\033\\\033]12;%s\033\\\033]4' "$1" "$2" "$3"
	shift 3
	i=0
	for c; do
		printf ';%d;%s' "$i" "$c"
		i=$((i + 1))
	done
	printf '\033\\'
}

# Same names as THEMES in dashboard/site/theme.js and the map in proxy/Caddyfile.
# Cyberpunk's colours are the -t theme in compose.yaml, so it sends none.
case $theme in
starship) colours '#050a14' '#e3f2ff' '#58c4ff' '#1e3a5a' '#ff6a5c' '#5fe3a1' '#ffad42' '#58c4ff' '#c49bff' '#7fe6f0' '#c3d8ec' \
	'#8eaecd' '#ff988f' '#95edc1' '#ffd08a' '#8ed7ff' '#dcc4ff' '#b0f2f7' '#ffffff' ;;
nordic) colours '#111315' '#ebe5d8' '#cfb07a' '#2c3034' '#f06262' '#93c08b' '#cfb07a' '#8aa9c9' '#b893b8' '#9ec4d8' '#d0cabc' \
	'#a49d8e' '#f59494' '#b8d5b2' '#e5cfa3' '#b3c9df' '#d4b8d4' '#c5dde9' '#f7f3ea' ;;
# Callisto keeps a dark terminal like the keyboard themes (the programs in it expect one): slate ink with its pastels.
callisto) colours '#1f2730' '#eef0f5' '#8fb3f7' '#36414a' '#f28a9a' '#7fd1b9' '#f2c26b' '#8fb3f7' '#c79af0' '#7fd1d8' '#d5dae3' \
	'#7d8794' '#ffa8b4' '#a6e3cf' '#f7d798' '#b5cdfa' '#dcbcf6' '#a6e3e8' '#ffffff' ;;
callisto-dark) colours '#12161c' '#e8ebf2' '#8fb3f7' '#2a313b' '#ff7a8a' '#5fd3a4' '#f2b25c' '#8fb3f7' '#c79af0' '#7fd1d8' '#c9ced8' \
	'#6b7582' '#ff9ca8' '#8fe3c0' '#f7cc8a' '#b5cdfa' '#dcbcf6' '#a6e3e8' '#ffffff' ;;
# The keyboard themes (Latte, Garden, Graphite) keep a dark terminal (the programs in it expect one), in each ink.
latte) colours '#23180f' '#fbf4ea' '#a9d3ee' '#453325' '#eb8a7f' '#95b477' '#dba66c' '#8fc3e6' '#d491b0' '#7cc4d4' '#d9ccbd' \
	'#9c8a7b' '#f8a69c' '#b6d39c' '#f6c591' '#b5dcf5' '#e1acc4' '#a3dbe6' '#fffaf2' ;;
garden) colours '#141d12' '#f6f3ea' '#e2533c' '#2c3a29' '#f07a64' '#8fc283' '#d9b96a' '#8fb0d8' '#d79ac0' '#76bfae' '#d6d3c6' \
	'#7f8c79' '#f79c8a' '#b1d9a6' '#ecd193' '#b0c8e8' '#e6b7d4' '#9cd6c8' '#fffdf7' ;;
graphite) colours '#17191d' '#eceef1' '#f2c230' '#2e3238' '#ef8a80' '#93c48a' '#f2c230' '#8fb0dd' '#cf9bd0' '#7fc3c9' '#c9cdd3' \
	'#7c828b' '#f7a69e' '#b2d8aa' '#ffe27f' '#b0c9ec' '#e0b9e1' '#a5d9de' '#f9fafb' ;;
*) theme=cyberpunk ;;
esac

# The status bar's colours, after attaching: tmux has one set for every browser, so the last one to open wins.
if [ "$session" = claude ]; then
	# Login shell: claude lives in ~/.local/bin, which ~/.profile adds to PATH.
	exec tmux -u -L bserver -f "$dir/tmux.conf" new-session -A -s claude -c "$HOME/homeserver" 'bash -lc "claude; exec bash -l"' \; source-file "$dir/themes/$theme.tmux"
fi
exec tmux -u -L bserver -f "$dir/tmux.conf" new-session -A -s shell \; source-file "$dir/themes/$theme.tmux"
