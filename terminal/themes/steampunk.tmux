# Steampunk colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this in
# each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# Text contrast is at least 6:1.
set -g status-style 'bg=#15313a,fg=#b3c6c1'
set -g status-left '#[fg=#1d110b,bg=#e89b80,bold] BSERVER #[default]#[fg=#74cdb5,bold] // #S #[default] '
set -g status-right '#[fg=#f4ecd8]%a %d %b  #[fg=#e8c06c,bold]%H:%M '
set -g window-status-current-style 'fg=#e8c06c,bg=#21444f,bold'
# Muted, not the line colour: that is too faint to see a split.
set -g pane-border-style 'fg=#b3c6c1'
set -g pane-active-border-style 'fg=#e89b80'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#ffab4f,bg=#15313a'
set -g mode-style 'fg=#1d110b,bg=#e8c06c'
