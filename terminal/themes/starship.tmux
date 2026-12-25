# Starship colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this in
# each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# Text contrast is at least 5.8:1.
set -g status-style 'bg=#0a172b,fg=#8eaecd'
set -g status-left '#[fg=#050a14,bg=#58c4ff,bold] CALLISTO #[default]#[fg=#ffad42,bold] // #S #[default] '
set -g status-right '#[fg=#e3f2ff]%a %d %b  #[fg=#58c4ff,bold]%H:%M '
set -g window-status-current-style 'fg=#58c4ff,bg=#1e3a5a,bold'
# Muted, not the line colour: that is too faint to see a split.
set -g pane-border-style 'fg=#8eaecd'
set -g pane-active-border-style 'fg=#58c4ff'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#ffad42,bg=#0a172b'
set -g mode-style 'fg=#050a14,bg=#58c4ff'
