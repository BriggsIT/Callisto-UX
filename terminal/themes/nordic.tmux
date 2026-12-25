# Nordic colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this in
# each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# Text contrast is at least 6.2:1.
set -g status-style 'bg=#1a1d20,fg=#a49d8e'
set -g status-left '#[fg=#111315,bg=#cfb07a,bold] CALLISTO #[default]#[fg=#9ec4d8,bold] // #S #[default] '
set -g status-right '#[fg=#ebe5d8]%a %d %b  #[fg=#cfb07a,bold]%H:%M '
set -g window-status-current-style 'fg=#cfb07a,bg=#2c3034,bold'
# Muted, not the line colour: that is too faint to see a split.
set -g pane-border-style 'fg=#a49d8e'
set -g pane-active-border-style 'fg=#cfb07a'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#f29a48,bg=#1a1d20'
set -g mode-style 'fg=#111315,bg=#cfb07a'
