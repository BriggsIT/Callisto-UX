# Latte colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this
# in each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# The bar is the dashboard's cream keycap one, with the coffee-brown C key, baby-blue session name; the terminal itself stays dark (session.sh).
# Text contrast is at least 5.6:1.
set -g status-style 'bg=#fffaf2,fg=#685648'
set -g status-left '#[fg=#fffaf2,bg=#8a5a3b,bold] CALLISTO #[default]#[fg=#41677f,bold] // #S #[default] '
set -g status-right '#[fg=#3e2a1c]%a %d %b  #[fg=#784f34,bold]%H:%M '
set -g window-status-current-style 'fg=#3e2a1c,bg=#d6ecfa,bold'
# The terminal's bright black, not a bar colour: borders are drawn on the dark terminal.
set -g pane-border-style 'fg=#9c8a7b'
set -g pane-active-border-style 'fg=#a9d3ee'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#854a0e,bg=#fffaf2'
set -g mode-style 'fg=#23180f,bg=#a9d3ee'
