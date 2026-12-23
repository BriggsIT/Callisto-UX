# Creamy Periwinkle colours for the browser terminal's tmux (status bar, pane borders, messages). session.sh reads this
# in each time a browser attaches with this theme; tmux.conf has the rest. Same options in every theme's file.
# The bar is the dashboard's cream one, with the F key; borders and the selection are on the dark terminal.
# Text contrast is at least 4.6:1.
set -g status-style 'bg=#e7dbdd,fg=#535771'
set -g status-left '#[fg=#2c3354,bg=#a3afdd,bold] FSERVER #[default]#[fg=#71382b,bold] // #S #[default] '
set -g status-right '#[fg=#2c3354]%a %d %b  #[fg=#555f89,bold]%H:%M '
set -g window-status-current-style 'fg=#2c3354,bg=#d5d7e9,bold'
# The terminal's bright black, not a bar colour: borders are drawn on the dark terminal.
set -g pane-border-style 'fg=#868ca3'
set -g pane-active-border-style 'fg=#a3afdc'
# Messages and the Ctrl-b : prompt; mode-style is the copy-mode selection.
set -g message-style 'fg=#954f07,bg=#e7dbdd'
set -g mode-style 'fg=#15192b,bg=#a3afdc'
