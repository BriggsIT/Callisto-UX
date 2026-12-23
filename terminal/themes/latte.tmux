# Creamy Latte colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this
# in each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# The bar is the dashboard's cream one, with the F key; borders and the selection are on the dark terminal.
# Text contrast is at least 4.8:1.
set -g status-style 'bg=#f0dec9,fg=#695545'
set -g status-left '#[fg=#45301f,bg=#cc975e,bold] FSERVER #[default]#[fg=#7d5539,bold] // #S #[default] '
set -g status-right '#[fg=#45301f]%a %d %b  #[fg=#865619,bold]%H:%M '
set -g window-status-current-style 'fg=#45301f,bg=#e9cdb0,bold'
# The terminal's bright black, not a bar colour: borders are drawn on the dark terminal.
set -g pane-border-style 'fg=#9c8a7b'
set -g pane-active-border-style 'fg=#dba66c'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#944e04,bg=#f0dec9'
set -g mode-style 'fg=#23180f,bg=#dba66c'
