# Cyberpunk colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this in
# each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# Text contrast is at least 7:1, except magenta on the bar (5.9:1).
set -g status-style 'bg=#0b1120,fg=#8ea3c4'
set -g status-left '#[fg=#05070d,bg=#22d3ee,bold] CALLISTO #[default]#[fg=#ff2bd6,bold] // #S #[default] '
set -g status-right '#[fg=#e4f6ff]%a %d %b  #[fg=#22d3ee,bold]%H:%M '
set -g window-status-current-style 'fg=#22d3ee,bg=#1c2a44,bold'
# Muted, not the line colour: that is too faint to see a split.
set -g pane-border-style 'fg=#8ea3c4'
set -g pane-active-border-style 'fg=#22d3ee'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#fcee0a,bg=#0b1120'
set -g mode-style 'fg=#05070d,bg=#22d3ee'
