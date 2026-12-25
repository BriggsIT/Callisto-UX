# Graphite colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this
# in each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# The bar is the dashboard's cream keycap one, with the graphite C key, mustard session name; the terminal itself stays dark (session.sh).
# Text contrast is at least 5.5:1.
set -g status-style 'bg=#f9fafb,fg=#4b4e53'
set -g status-left '#[fg=#f9fafb,bg=#5f6670,bold] CALLISTO #[default]#[fg=#855800,bold] // #S #[default] '
set -g status-right '#[fg=#1f2328]%a %d %b  #[fg=#50565f,bold]%H:%M '
set -g window-status-current-style 'fg=#1f2328,bg=#ffe27f,bold'
# The terminal's bright black, not a bar colour: borders are drawn on the dark terminal.
set -g pane-border-style 'fg=#7c828b'
set -g pane-active-border-style 'fg=#f2c230'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#854a0e,bg=#f9fafb'
set -g mode-style 'fg=#17191d,bg=#f2c230'
