# Check the editor with a keyboard

Use a fresh local browser profile and a disposable project. Follow the
[local setup](../../CONTRIBUTING.md), open the 2D editor (`/?editor=1`)
and choose **Empty Project**. Leave your own projects closed.

| Step | What to check |
| --- | --- |
| Tab through the toolbar from **Animate** to **Select**, then use Shift+Tab to go back. | Focus stays visible in both directions. Distinguish the focus outline from the active tool style. |
| Reach **Help & documentation** and press Enter. | Help opens with focus in the search field. |
| Type `mesh` one letter at a time. | The complete word appears. Check that typing does not switch tools, change the project or trigger editor shortcuts. |
| Cycle through the dialog with Tab and Shift+Tab. | Focus stays inside Help and every focused control is visible. |
| Return to search and press Escape once. | Help closes and focus returns to **Help & documentation**. Tab should continue from that button. |

## Observed in Chrome on macOS

In a local production preview, Tab from Animate reached Select with a
2 px yellow outline. Enter on Help focused search, which accepted `mesh`.
Escape returned focus to the Help button with its outline visible.

Choosing Empty Project left focus on the page body. Check where the first
Tab lands. The checks above used targeted keyboard navigation between
controls. The full tab cycle and unintended changes to project data still
need separate verification.

When reporting a failure, include the tool, browser, OS, starting control,
keys pressed and where focus actually landed. Use a fresh empty project
to check whether it happens again.
