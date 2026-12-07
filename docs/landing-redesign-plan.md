# SpecAI homepage redesign

## Executive summary

Make the interactive example the centerpiece of the SpecAI homepage. On desktop, visitors follow Alex Chen’s email through one project workspace. Scrolling or selecting a step changes the view from Inbox to Team chat to Requirements. Clicking Approve change creates a version and posts the decision in chat.

## In scope

- The review covered six distinct desktop screens, listed here in page order. The image numbers refer to the attachment labels.

| Screen reviewed | Attachment | What is visible |
| --- | --- | --- |
| Hero and navigation | #7 | “What did we agree to build?” with two messages and a calendar invitation |
| Product introduction | #6 | Shared knowledge base diagram and source-logo strip |
| Inbox | #5 | Maya’s forwarded client email and the proposed release change |
| Team chat | #4 and #3 | The same conversation at two playback points, first the question alone, then the cited reply and follow-up |
| Requirements | #2 | Suggested wording, approval control, and version history |
| Closing CTA and footer | #1 | Signup, Docs, footer links, and the SPECAI wordmark |

- Keep the six-section story, cream and pine identity, Space Grotesk typography, light and dark themes, Clerk account actions, and the distinction between an example and a live integration.
- Plan design tokens, section composition, motion timing, mobile layouts, keyboard access, reduced motion, performance budgets, metadata, and a social preview image. Build on the existing shadcn/ui components, Magic UI assets, Aceternity evidence trace, and Motion playback.
- Assess proposed content by visitor value and available evidence. Include a prioritized backlog and independently shippable phases with likely files, dependencies, estimates, risks, and acceptance checks in the finished plan.

## Product proof

**The interactive walkthrough is the centerpiece.** A visitor can inspect the client email, follow the agent’s citation, approve the suggested wording, and see the new version and chat update. Keep the example label visible at its entrance. Approval remains an explicit visitor action.

## Audit findings

- The existing email, chat, and document share approval state and revision links. The repeated two-column layout makes their relationship harder to see. Carrying the same short citation label through all three views would give readers a point of reference.
- The chat reserves at least 21rem while its first message plays. Attachment #4 shows how much of the panel is empty on entry. Put the question and complete cited answer in the first frame, then use the space below for the follow-up.
- Muted text against the page background measures 6.77:1 in light mode and 10.14:1 in dark mode. The light theme’s pine focus outline disappears against the closing CTA’s pine background. Give that band a contrasting focus token and test it with the keyboard.

The 75rem container, Space Grotesk, Geist Mono, local icons, theme tokens, Clerk actions, and Motion 15 are already in the web app. Reuse the existing section visibility clock, reduced-motion support, and version selection. The desktop screenshots establish layout and rhythm. Mobile, dark-mode contrast across all controls, actual render performance, and signed-in behavior need browser verification.

## Walkthrough contract

Desktop layout sketch:

~~~text
Example walkthrough · Release planning       [Client email · Alex Chen]
[Inbox]   [Team chat]   [Requirements]                [Reset walkthrough]
────────────────────────────────────────────────────────────────────────
Dev       Are we building the approval step in this release?
SpecAI    Yes in the approved spec. Alex asked to move it to the next
          release. Maya is reviewing the request.
          [Original spec]   [Client email · Alex Chen]
~~~

This sketch shows the Team chat step. Keep the question, answer, and citations in the same reading area. Keep the header in place across all three desktop views.

| Fixed in the desktop workspace header | Changes in the workspace body |
| --- | --- |
| Example walkthrough · Release planning | **Inbox.** Maya forwards Alex’s email. Show the original rule, the client’s words, and the pending edit. |
| Client email · Alex Chen | **Team chat.** Display the developer’s question and the complete cited answer together on entry. Introduce Jo’s follow-up afterward. |
| Inbox · Team chat · Requirements · Reset walkthrough | **Requirements.** Show the proposed change, current approved wording, reviewer, and version history. |

Keep all three header elements present across all steps. The citation opens the same excerpt wherever the visitor is. Closing it returns focus to the citation and preserves the current step. Selecting a historical chat citation selects the corresponding document revision.

**Pin and scroll distances.** Keep the site nav sticky at the top of the viewport. Measure its actual height (desktop target 64px). The workspace sticks 16px below the nav, leaves at least 16px below its controls, and releases at the end of its own section. The example label, project title, citation, step links, and reset occupy one persistent workspace header. Only the body changes. The nav’s background can change on scroll while its height stays stable.

Let U be viewport height minus the measured nav height and the two 16px gaps. Give each step D = clamp(480px, 0.85 × U, 760px) of native page scroll. Size the sticky shell to the tallest settled view, including the approved state. The track height is the shell height plus 3 × D. Measure progress from where the shell first sticks. Inbox occupies 0 to D, Team chat D to 2D, and Requirements 2D to 3D, after which the page continues into the CTA. For a 900px viewport and a 64px nav, each step gets about 683px. Visitors may scroll straight through all three steps without approving.

**Step navigation.** Place a named anchor at the start of each interval. The visible step links jump to those anchors with the sticky offset applied once. Identify the selected step with text and `aria-current="step"`. Explicit keyboard jumps take focus to the destination heading. Passive scrolling never moves focus. Keep a focused control available until focus leaves it, including when scrolling across a step boundary.

**Approval.** Mouse, touch, Enter, or Space on Approve change records one local approval. Create one history entry, append one team update, and preserve the older question and answer. Keep the existing separately confirmed Jira and Confluence demo previews after approval. The walkthrough stays labeled as an example.

**Reset.** A visible Reset walkthrough control clears approval and simulated follow-ups, restores the original document plus its pending suggestion, and returns to Inbox. Chat replay, if retained, replays only the conversation. Its label must distinguish it from a full reset.

**Resize, zoom, and reduced motion.** Pin only at viewport widths of at least 1024 CSS px and heights of at least 720 CSS px, when the tallest workspace state fits within U. Recheck after fonts load, the nav or shell size changes, or the visitor resizes or zooms. Otherwise use three naturally sized sections in reading order with the same anchors and controls. Reduced-motion visitors always get this stacked, settled layout. The page itself scrolls in either layout.

Keep one walkthrough state above the layout switch. Preserve approval, version history, selected revision, chat progress, and the open citation across both directions. On a layout change inside the walkthrough, remember the current step and focused control before reflow. Align that step to its new anchor once, instantly, after measuring. Preserve focus on the equivalent control and defer alignment until close if a citation dialog owns focus. Outside the walkthrough, leave the reader’s position alone. Only Reset clears the example.

## Visual system

Use one recurring source citation to tie the story together. Muted red marks the incoming evidence, apricot marks a proposal, and pine or mint marks the project and approved result. Give each state a visible text label.

- Keep the existing light tokens for paper (#FAF7F0), ink (#162E31), pine (#125950), and mint (#BAE9D8). Dark equivalents are petrol (#102326), light ink (#F5F2E8), mint action (#B5EAD5), and green surface (#17473E). Add a focus token for dark CTA surfaces.
- Consolidate headings into fluid Space Grotesk ranges: hero 56–108px, section 40–72px, panel 24–32px. Use clamp() between mobile and desktop bounds. Body copy runs 16–20px. Use Geist Mono at 12–14px for senders, timestamps, and revisions.
- Use a 4/8/12/16/24/32/48/64/96px spacing scale, 20px minimum mobile gutters, and a 1200px content limit. Give the workspace the full container width. Reserve two columns inside it for the document and history. Replace repeated large chapter gaps with space where the reader changes tasks.
- Use 8px radii for evidence cards and 16px for the workspace. Use a 1px divider for grouping and a stronger border for interactive fields. Keep most surfaces flat. Reserve one soft shadow for the lifted hero invite and one for overlays.
- Primary buttons use pine with distinct hover, pressed, focus, disabled, and confirmed states. Citation chips are named buttons or links. Status badges are text. The sender and timestamp remain readable at 200% zoom. Use shadcn buttons, avatars, Sheet, Dialog, and document history controls already present.

## Motion and section direction

### Hero composition and signature motion

Use the two messages and the calendar invitation to show how a single unanswered question becomes a meeting. At desktop widths, center a 12-column grid within 1200px. Give five columns to the headline, supporting sentence, and “How SpecAI helps” link, one to the gutter, and six to the card composition. Set the developer’s question at upper left, Maya’s reply slightly lower and to the right, and the wider muted-red invitation across the bottom. Let the paper edges overlap but keep every line of text exposed. Below 1024px, put the copy first and the cards beneath it. On narrow phones, reduce the stagger and let each card grow with its text.

**First paint.** Server-render the nav, headline, link, and all three legible cards. Reserve their final space from the first frame. On first hero entry, play one short sequence from small offsets. If initialization is late enough that the hero has left view, keep the settled composition. The headline and link stay stationary and usable throughout.

| Time from entry | Card movement |
| --- | --- |
| 0–280ms | The developer’s question settles 8px downward onto the paper. |
| 320–640ms | Maya’s reply slides 12px in from the right and comes to rest below the question. |
| 760–1320ms | The calendar invitation drops 16px and rotates from −2° to level across the lower edges of both messages. Its solid red edge and “Requirements alignment” title supply the final beat. |

**Budget.** Cap the signature at 1.32s, one moving card at a time, one playback per page visit. Animate transforms only, using the existing Motion dependency and entrance easing. End it immediately if the hero leaves view. Reduced motion shows the final composition from first paint. Keep Inbox → Team chat to a short dissolve of at most 180ms. Approval is a separate, visitor-triggered action with immediate version and chat updates and up to 180ms of local confirmation.

Use the installed Motion library for visibility and scroll progress, native sticky positioning, and CSS for simple state changes. A second animation engine or scroll controller adds another event loop and complicates keyboard, anchor, and reduced-motion behavior. Use transforms and opacity for movement. Keep SVG path animation local to the diagram, with geometry measured on resize.

| Section | Intended behavior |
| --- | --- |
| Hero and nav | Use the three-card sequence above. Give the sticky nav a solid backdrop after scrolling. “How SpecAI helps” leads to screen two. |
| Product explanation | Shorten the five-line desktop heading to “One shared project knowledge base.” Keep the first sentence explicit about SpecAI. Use the existing Magic UI beams and pausable source marquee. Stack the introduction and diagram on smaller screens. |
| Inbox | Highlight Alex’s words, then reveal the matching proposed wording. Use the existing Aceternity evidence trace for the local connection. Keep the sender, destination, and excerpt readable throughout. |
| Team chat | Reserve space for the first question and cited reply. Reveal the follow-up as one message, followed by its citation. Keep the full conversation immediately available. |
| Requirements | Emphasize the changed phrase when the reader enters. On approval, settle the replacement text, add a history entry and show the shared chat update. Preserve focus and announce the result once. |
| Closing CTA and footer | Group Sign up and Read the docs closer to “Give your team one place to ask.” Keep the large SPECAI wordmark. On roomy screens, one short reveal as it enters view is sufficient. |

Target 140–200ms for direct feedback, 280–400ms for panel transitions, and 60–100ms between related elements. Start with cubic-bezier(.22,1,.36,1) for entrances. Leave time to read between chat beats. Pause timed playback offscreen and in hidden tabs. Keep primary buttons stationary under the pointer. Additional magnetic effects, tickers, parallax, and 3D assets would compete with the approval interaction.

## Content priorities

| Priority | Content | Reason or release condition |
| --- | --- | --- |
| Must-have | Interactive example and source-to-decision comparison | The current rule, proposed rule, and approved result provide a concrete before-and-after inside the story. |
| Must-have | Product explanation, example source logos, signup and Docs | These cover what the product does and where the visitor can go next. |
| Nice-to-have | Role-specific entry links for developers, analysts, PMs, and freelancers | Add if visitor testing shows people struggle to find their part of the story. Reuse the same walkthrough. |
| Nice-to-have | Access and permissions explanation or FAQ | Add when verified product behavior answers a recurring question. Authentication alone does not establish project isolation. |
| Deferred | Expanded integrations grid, social proof, pricing, waitlist | Publish only verified connector statuses, permissioned quotes, and owner-approved pricing or access terms. Omit invented figures and testimonials. |

## Quality and verification

- While in Team chat, cross the pinned/stacked threshold in both directions by resizing and by zooming. Repeat after approval with a historical revision selected and with the citation dialog open. Verify the same step, revision, citation focus return, one history entry, and one chat update. Jump to each step by keyboard and check that both headers clear the destination. Scroll backward, then past the walkthrough while the edit is still pending.
- Capture first paint with JavaScript delayed and measure the hero sequence with a performance trace. Verify all three cards remain readable, the link responds during playback, the invitation settles by 1320ms, and returning from the walkthrough leaves the hero settled.

- Test 390px, 834px, 1440px, short landscape, 200% zoom, both themes, keyboard-only, and reduced motion. Confirm step jumps, backtracking, citation focus return, approval exactly once, reset from every step, and page refresh. Use semantic headings, one accessible copy of marquee items, and a polite live region for explicit approval. Keep passive scroll feedback silent.
- Verify WCAG AA contrast including text, interactive boundaries, and focus. Review the hero, chat question and answer, and complete footer wordmark for cropping. Screenshot every step in both themes.
- Measure production Lighthouse mobile before and after. Target LCP under 2.5s, CLS below 0.1, and field INP at or below 200ms at the 75th percentile when field data exists. Record the route JS delta and use a performance trace on a midrange mobile profile to check the 16.7ms frame budget during active motion. Defer nonessential enhancements and preserve server-rendered copy. Reuse the current fonts and local SVG logos.
- Review page title, description, canonical URL, and a 1200×630 OG image with the headline and a recognizable example artifact. Verify working Clerk and Docs destinations, pnpm web lint, typecheck, and production build. Browser results and build results are separate release checks.

## Execution roadmap and prioritized backlog

Estimates below assume one engineer, the existing local demo, and no new runtime dependency. Each phase can ship against the existing homepage.

| Item | Impact | Effort | Phase | Likely files, main risk, and done check |
| --- | --- | --- | --- | --- |
| Tokens and baseline | High | 0.5–1 day | 1 | landing.css and layout.tsx. Limit token changes to landing surfaces. Capture baseline screenshots, contrast, performance and JS size. |
| Hero, nav, product intro | High | 1 day | 2 | page.tsx, home-visuals.tsx, landing.css. Keep first paint stable and verify the purpose is clear by screen two. |
| Continuous accessible workspace | Highest | 2–3 days | 3 | release-story.tsx and landing.css. Prevent scroll and step links from fighting. Verify one instance of state, working citations, keyboard access, and the mobile stack. |
| Motion, approval, reset and closing CTA | High | 1–2 days | 4 | story-motion.tsx, release-story.tsx, page.tsx. Test interrupted playback, repeated approval, reset, and reduced motion. |
| Release checks and metadata | High | 1 day | 5 | page.tsx, route metadata/OG assets, targeted regression tests. Compare production measurements and exercise signed-in and signed-out entry points. |

## Open questions

The revised plan is awaiting owner approval before Phase 1 or any source changes.
