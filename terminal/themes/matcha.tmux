# Creamy Matcha colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this
# in each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# The bar is the dashboard's cream one, with the F key; borders and the selection are on the dark terminal.
# Text contrast is at least 4.6:1.
set -g status-style 'bg=#d9e3d9,fg=#515e48'
set -g status-left '#[fg=#2d3a22,bg=#a5b8aa,bold] FSERVER #[default]#[fg=#435339,bold] // #S #[default] '
set -g status-right '#[fg=#2d3a22]%a %d %b  #[fg=#56675b,bold]%H:%M '
set -g window-status-current-style 'fg=#2d3a22,bg=#d5ddd3,bold'
# The terminal's bright black, not a bar colour: borders are drawn on the dark terminal.
set -g pane-border-style 'fg=#87917e'
set -g pane-active-border-style 'fg=#97b9a0'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#97510a,bg=#d9e3d9'
set -g mode-style 'fg=#161d10,bg=#97b9a0'
