# Design rules

How Get Me Deployed looks and behaves. Changed on 6 December 2026. Code: `web/src/design/system.css` (tokens and components).

## What was wrong with the old screens

| Problem | Where |
|---|---|
| Small text: much of it 10.5px to 14px, in grey, and heavy (800) everywhere, so nothing stood out | all screens |
| Seven or more menu items (nine for the owner), plus avatar, credit ring, top-up, feedback and log out in a dark side panel | every signed-in screen |
| Boxes inside boxes: a window on a gradient, a panel in the window, cards in the panel, each scrolling on its own | Home, Jobs, AI, Settings, Profile |
| Several buttons of equal weight, so the next step was not clear | Home, AI, Jobs, Plans |
| Many numbers, pills, coloured dots and initials that did not help a decision (four count tiles, a week chart, two rings) | Home, Jobs |
| A large animated mascot and its speech bubble floating over content and buttons | Jobs, Profile, Settings, Plans |
| Long explanations shown all the time | AI, Ask, Plans, Pricing |
| Controls under 44px (filter tabs, chips, links, nav labels at 10.5px) | Jobs, public header and footer |
| Prices said "include GST" although the business is not GST registered | Pricing, Plans |
| Refund page covered only UPI payments, not card payments | Refunds |

## The rules we follow

1. **One primary action per screen.** One filled button; everything else is an outline button or a link. [GOV.UK button](https://design-system.service.gov.uk/components/button/), [Von Restorff effect](https://lawsofux.com/von-restorff-effect/)
2. **Few choices.** At most five items in the main menu: Home, Jobs, AI tools, Ask, Account. The rest sits inside Account. [Hick's law](https://lawsofux.com/hicks-law/), [Choice overload](https://lawsofux.com/choice-overload/)
3. **Large type.** Body 17px, nothing a person must read under 16px (menu labels on phones are 14px, with an icon). Headings are clearly bigger, not just heavier. [GOV.UK type scale](https://design-system.service.gov.uk/styles/type-scale/), [USWDS typography](https://designsystem.digital.gov/components/typography/)
4. **Comfortable lines.** Line height 1.55, one column of about 66 characters. [USWDS typography](https://designsystem.digital.gov/components/typography/)
5. **Show less.** Remove anything that does not help the person decide or act. [Nielsen heuristic 8](https://www.nngroup.com/articles/ten-usability-heuristics/), [GOV.UK: do the hard work to make it simple](https://www.gov.uk/guidance/government-design-principles)
6. **Progressive disclosure.** Rare options sit behind a clearly labelled "show more" line, one level deep. [NN/g progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/)
7. **Plain, short words.** Say what the person can do, in their language. Errors say what happened and what to do. [Nielsen heuristics 2 and 9](https://www.nngroup.com/articles/ten-usability-heuristics/)
8. **Space and lines instead of boxes.** Group by spacing and a thin divider; a border only around a thing you can choose (a plan, a dialog). [Law of proximity](https://lawsofux.com/law-of-proximity/)
9. **Same layout everywhere.** Header, page title, content, one action. Familiar patterns: tabs at the bottom on phones. [Jakob's law](https://lawsofux.com/jakobs-law/), [Nielsen heuristic 4](https://www.nngroup.com/articles/ten-usability-heuristics/)
10. **Big targets.** Buttons, menu items, checkboxes rows and disclosure lines are at least 44px high (above the 24px AA minimum). [WCAG 2.2 target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), [Fitts's law](https://lawsofux.com/fittss-law/)
11. **Strong contrast.** Text at least 4.5:1, control borders at least 3:1, in light and dark. Never colour alone. [WCAG contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)
12. **Visible focus** on every control, never hidden behind a bar. [WCAG focus visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html), [focus not obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)
13. **Always show what is happening** and let people back out: loading and saved messages, Back and Cancel, confirm before money or deletion. [Nielsen heuristics 1, 3 and 5](https://www.nngroup.com/articles/ten-usability-heuristics/)
14. **Works on a small phone.** 375px wide with no sideways scroll; text reflows. [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)
15. **Follow the device.** Light or dark from the system (a manual choice stays in Settings), and reduced motion is respected. No decoration that moves; the mascot is a small still mark that never covers a control. [Apple HIG typography](https://developer.apple.com/design/human-interface-guidelines/typography) and [Material 3 typography](https://m3.material.io/styles/typography/applying-type) are further reading on type (their pages need a browser to read; no rule here rests on them alone).

## Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| bg | #ffffff | #111512 | page |
| surface | #f3f5f2 | #1b211d | quiet fill |
| ink | #17201b | #eef2ef | text |
| soft | #49544d | #b7c1ba | secondary text |
| line | #dde2de | #2f3832 | dividers |
| field | #707b74 | #7f8b83 | control borders |
| accent | #1d6a46 | #8fd6ae | primary button, links, current item |

Font: the device's own sans-serif (no font download). These rules replace the older visual reference in `docs/design/REFERENCE.md`.

## Telemetry slugs

Buttons and links that matter carry `data-t="area-action"` (for example `jobs-apply`). Only that fixed slug and the page name are sent; never button text or input values.
