# Callisto colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this
# in each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# The bar is the dashboard's frosted white one with the slate name pill; the terminal itself stays dark (session.sh).
# Text contrast is at least 4.9:1.
set -g status-style 'bg=#eef0f5,fg=#5d6672'
set -g status-left '#[fg=#ffffff,bg=#36414a,bold] CALLISTO #[default]#[fg=#7a4bb8,bold] // #S #[default] '
set -g status-right '#[fg=#36414a]%a %d %b  #[fg=#3a62c4,bold]%H:%M '
set -g window-status-current-style 'fg=#36414a,bg=#d6def4,bold'
# The terminal's bright black, not a bar colour: borders are drawn on the dark terminal.
set -g pane-border-style 'fg=#7d8794'
set -g pane-active-border-style 'fg=#8fb3f7'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#3a62c4,bg=#eef0f5'
set -g mode-style 'fg=#1f2730,bg=#8fb3f7'
