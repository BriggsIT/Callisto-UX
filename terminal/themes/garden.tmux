# Garden colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this
# in each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# The bar is the dashboard's cream keycap one, with the leaf-green C key, tomato session name; the terminal itself stays dark (session.sh).
# Text contrast is at least 4.5:1.
set -g status-style 'bg=#fffdf7,fg=#505c4b'
set -g status-left '#[fg=#fffdf7,bg=#4f7a4a,bold] CALLISTO #[default]#[fg=#bd2e18,bold] // #S #[default] '
set -g status-right '#[fg=#22311f]%a %d %b  #[fg=#456940,bold]%H:%M '
set -g window-status-current-style 'fg=#22311f,bg=#9cc28c,bold'
# The terminal's bright black, not a bar colour: borders are drawn on the dark terminal.
set -g pane-border-style 'fg=#7f8c79'
set -g pane-active-border-style 'fg=#e2533c'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#854a0e,bg=#fffdf7'
set -g mode-style 'fg=#141d12,bg=#e2533c'
