# Callisto Dark colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this
# in each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# Near-black blue with the dashboard's pastels. Text contrast is at least 6:1.
set -g status-style 'bg=#1c2129,fg=#9aa5b0'
set -g status-left '#[fg=#12161c,bg=#8fb3f7,bold] CALLISTO #[default]#[fg=#c79af0,bold] // #S #[default] '
set -g status-right '#[fg=#e8ebf2]%a %d %b  #[fg=#7fd1b9,bold]%H:%M '
set -g window-status-current-style 'fg=#e8ebf2,bg=#2f3a4c,bold'
# The terminal's bright black, not a bar colour: 3:1 and more on the terminal.
set -g pane-border-style 'fg=#6b7582'
set -g pane-active-border-style 'fg=#8fb3f7'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#8fb3f7,bg=#1c2129'
set -g mode-style 'fg=#12161c,bg=#8fb3f7'
