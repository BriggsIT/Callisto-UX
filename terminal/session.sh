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
steampunk) colours '#112a31' '#f4ecd8' '#e8c06c' '#2d5561' '#f58a7c' '#a6d67f' '#e8c06c' '#8fb8dc' '#dba0b4' '#74cdb5' '#d9d6c6' \
	'#9fb3ae' '#f9a89b' '#c4e5a8' '#f6dc9a' '#b8d4ec' '#efc4d2' '#a8e6d5' '#fffaf0' ;;
# The Creamy themes keep a dark terminal (the programs in it expect one), in each palette's ink.
latte) colours '#23180f' '#fbf4ea' '#dba66c' '#453325' '#eb8a7f' '#95b477' '#dba66c' '#87a7d0' '#d491b0' '#71b6b6' '#d9ccbd' \
	'#9c8a7b' '#f8a69c' '#b6d39c' '#f6c591' '#a6c2e7' '#e1acc4' '#99d4d3' '#fffaf2' ;;
periwinkle) colours '#15192b' '#fbeee6' '#a3afdc' '#30364f' '#f08683' '#7eb889' '#cdac63' '#93a2de' '#c993c3' '#70b6b9' '#cacddb' \
	'#868ca3' '#eeab99' '#a1d6ab' '#e9ca88' '#b2beec' '#d8aed3' '#99d4d6' '#fff8f1' ;;
matcha) colours '#161d10' '#f1f5ed' '#97b9a0' '#303b28' '#eb8b80' '#8eb775' '#caae63' '#83a9cf' '#ce95b4' '#7fb6a9' '#ccd1c2' \
	'#87917e' '#f9a69c' '#afd599' '#e5cd89' '#a3c4e6' '#e0adc8' '#a6d3c9' '#fdfcf6' ;;
*) theme=cyberpunk ;;
esac

# The status bar's colours, after attaching: tmux has one set for every browser, so the last one to open wins.
if [ "$session" = claude ]; then
	# Login shell: claude lives in ~/.local/bin, which ~/.profile adds to PATH.
	exec tmux -u -L bserver -f "$dir/tmux.conf" new-session -A -s claude -c "$HOME/homeserver" 'bash -lc "claude; exec bash -l"' \; source-file "$dir/themes/$theme.tmux"
fi
exec tmux -u -L bserver -f "$dir/tmux.conf" new-session -A -s shell \; source-file "$dir/themes/$theme.tmux"
