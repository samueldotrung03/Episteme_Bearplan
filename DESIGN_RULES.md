# Design rules

Checked after each milestone. **(blocking)** items must pass.

## Touch and layout
- Every tappable control is at least 44 x 44 pt on touch screens (about 44px on the web), even if it looks smaller. (blocking)
- Glass buttons stay 8px or more apart, or share one group.
- Content stays clear of the notch, the home indicator and screen edges (safe areas).
- Things used often sit within thumb reach on a phone.

## Text
- Body text is at least 16px on the web (17pt on iOS).
- Normal text has at least 4.5:1 contrast with what is behind it, including glass over a moving scene. Large text and control outlines need 3:1. (blocking)
- Text still fits and reads when the person's text size is set to 200%. (blocking)
- Meaning never depends on colour alone; add a label, icon or shape.

## Navigation
- A tab bar has 3 to 5 tabs, switches between sections and never runs an action.
- The person can always see where they are and get back.
- Every feature is reachable from the navigation.

## Controls and feedback
- Buttons say what they do with a verb. Dialogs: Cancel first, main action last, never Yes/No.
- Every press responds right away; waits longer than a moment show progress.
- Errors say what happened and how to fix it, in plain words.
- Deleting or other actions that can't be undone ask first and look different.
- Disabled controls look disabled and say why when it isn't obvious.

## Glass
- Glass sits on the navigation and controls layer, floating above content, not on the content itself.
- No glass stacked on glass.
- Clear glass has something to bend; over a flat colour use tinted glass.
- Allowed exception: the kit's own dialogs (`GlassDialog`) hold kit glass buttons and fields, as the kit intends.

## Accessibility
- Every control has a name a screen reader can say; images have alt text. (blocking)
- Keyboard focus is visible and moves in a sensible order. (blocking)
- A screen reader reads the screen in a sensible order.
- Reduced motion stops the scene and big movement; nothing flashes more than 3 times a second. (blocking)

## BearPlans rules already in place
- Keyboard shortcuts are listed only in Settings › Shortcuts, never as hint lines under features.
- No subtitle or helper line that only restates what the screen already shows.
- Never edit the Liquid Glass kit in `frontend/src/components/liquid-glass/`; style it with props, `className` and CSS.
- Check light and dark, and phone (390px) and wide (1280px) widths.
