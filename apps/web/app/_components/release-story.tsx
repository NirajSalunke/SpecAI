"use client"

import { useEffect, useState } from "react"
import { FileText, History, RotateCcw, Hash } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@workspace/ui/components/tabs"
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogClose,
} from "@workspace/ui/components/dialog"
import { SourceIcon } from "./source-icon"
import { TracingBeam } from "./tracing-beam"
import { Arrival, useStoryClock } from "./story-motion"
import {
  LandingSurface, landingBody, landingMono, landingSectionHeading,
  landingSplit, landingWrap, panelHeading, panelTitle, pineButton,
} from "./landing-ui"

const releaseSection = landingWrap + " " + landingSplit + " border-b border-line py-[clamp(4rem,8vw,8rem)] [@media(max-width:740px)]:py-14"
const releaseCopy = "[@media(min-width:1024px)_and_(min-height:720px)]:sticky [@media(min-width:1024px)_and_(min-height:720px)]:top-16 [@media(min-width:1024px)_and_(min-height:720px)]:self-start"
const contextRow = "my-[.4rem] flex items-center gap-[.4rem] text-[.85rem]"
const messageLink = "text-[.85rem] underline underline-offset-[.22em]"
const panelPadding = "p-[clamp(1rem,2.5vw,2rem)]"
const docPage = panelPadding + " [grid-area:1/1] min-h-64 text-[1.05rem] leading-[1.45]"
const historyTab = "h-auto min-h-[2.6rem] justify-start text-left whitespace-normal text-muted-ink! data-active:bg-sheet! data-active:text-ink!"

const current = "Include the approval step in this release."
const proposed = "Move the approval step to the next release."
const versionName = "Approval step deferred to next release"
const clientEmail = "Can we move the approval step to the next release?"

function ForwardedEmail({ approved }: { approved: boolean }) {
  return (
    <section className={releaseSection} id="request">
      <div className={releaseCopy}>
        <h2 className={landingSectionHeading}>Forward the conversation.</h2>
        <p className={landingBody}>
          Maya forwards one client email to the address assigned to her project.
          The team can trace the proposed edit back to the client’s own words.
        </p>
        <small className="mt-[1.1rem] block text-muted-ink">Fictional project walkthrough</small>
      </div>
      <Arrival>
        <LandingSurface>
          <div className={panelTitle}>
            <SourceIcon name="Gmail" /> Forwarded message
          </div>
          <div className={panelPadding}>
            <h3 className={panelHeading}>Fwd: Release scope</h3>
            <dl className={landingMono + " mt-[.8rem] mb-[1.3rem] grid grid-cols-[auto_1fr] gap-x-[.8rem] gap-y-1 text-muted-ink [&_dd]:[overflow-wrap:anywhere]"}>
              <dt>From</dt>
              <dd>Maya · Business analyst</dd>
              <dt>To</dt>
              <dd>release@inbox.specai.example</dd>
            </dl>
            <TracingBeam>
              <blockquote id="client-email" tabIndex={-1} className="mb-[.8rem] rounded-evidence bg-rose p-4 text-red">
                <small>Client email · From Alex Chen</small>
                <p className="mt-[.35rem] text-[1.2rem] leading-[1.35]">“{clientEmail}”</p>
              </blockquote>
            </TracingBeam>
            <div className={contextRow}>
              <SourceIcon name="Jira" size={18} /> Jira · Approval flow
            </div>
            <div className={contextRow}>
              <SourceIcon name="Confluence" size={18} /> Confluence · Release
              scope
            </div>
            <p className="my-2 text-[.9rem] text-muted-ink">
              <strong className="block">Original requirement</strong> {current}
            </p>
            <div className="mt-4 rounded-evidence bg-apricot px-4 py-[.9rem] text-amber">
              <small>{approved ? "Approved by Maya" : "Awaiting review"}</small>
              <p className="mt-[.4rem] mb-3">{proposed}</p>
              <a href="#client-email" className={messageLink}>Source email</a>
            </div>
          </div>
        </LandingSurface>
      </Arrival>
    </section>
  )
}

const messages = [
  {
    who: "Dev",
    time: "09:20",
    text: "@SpecAI, are we building the approval step in this release?",
  },
  {
    who: "SpecAI",
    time: "09:20",
    text: "It’s in the approved spec. The client asked to move it to the next release, and Maya is reviewing that change.",
  },
  { who: "Jo", time: "09:21", text: "@SpecAI, can you show us the request?" },
  {
    who: "SpecAI",
    time: "09:21",
    text: "Here’s the client’s email and the proposed edit.",
  },
]
function TeamChat({
  approved,
  selectVersion,
}: {
  approved: boolean
  selectVersion: (value: string) => void
}) {
  const [run, setRun] = useState(0)
  const [all, setAll] = useState(false)
  const [count, setCount] = useState(1)
  const { ref, time } = useStoryClock(7, run)
  useEffect(() => {
    const update = (seconds: number) =>
      setCount(
        1 +
          Number(seconds >= 1.6) +
          Number(seconds >= 4.4) +
          Number(seconds >= 6)
      )
    update(time.get())
    return time.on("change", update)
  }, [time])
  const shown = all ? messages.length : count
  return (
    <section id="chat" className={releaseSection}>
      <div className={releaseCopy}>
        <h2 className={landingSectionHeading}>Ask the project together.</h2>
        <p className={landingBody}>
          Mention @SpecAI in the team conversation. Everyone sees the answer,
          the source, and which decisions still need a human.
        </p>
      </div>
      <LandingSurface ref={ref}>
        <div className={panelTitle}>
          <Hash /> release-planning <small>Project group chat</small>
        </div>
        <ol className="grid min-h-[21rem] content-start gap-[1.1rem] p-[1.1rem] [@media(max-width:740px)]:min-h-[22rem]">
          {messages.slice(0, shown).map((msg, i) => (
            <li key={i} className="flex gap-[.7rem]">
              <Avatar>
                <AvatarFallback
                  className={msg.who === "SpecAI" ? "bg-mint text-mint-ink" : ""}
                >
                  {msg.who === "SpecAI" ? "S" : msg.who[0]}
                </AvatarFallback>
              </Avatar>
              <div>
                <div className="flex items-baseline gap-[.65rem]">
                  <strong>{msg.who}</strong> <time className={landingMono + " text-muted-ink"}>{msg.time}</time>
                </div>
                <p className="my-1 leading-[1.45]">{msg.text}</p>
                {i === 1 && (
                  <a href="#history" className={messageLink} onClick={() => selectVersion("original")}>
                    Spec at 09:20
                  </a>
                )}
                {i === 3 && (
                  <div className="flex flex-wrap items-center gap-[.6rem]">
                    <a href="#client-email" className={messageLink}>Client email</a>
                    <a href="#history" className={messageLink} onClick={() => selectVersion("change")}>
                      View proposed edit
                    </a>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
        {approved && (
          <p className="bg-mint px-4 py-[.8rem] text-mint-ink" role="status">
            Maya approved the change. The approval step is now scheduled for the
            next release.
          </p>
        )}
        <div className="flex items-center justify-between border-t border-line px-4 py-[.8rem]">
          <Button
            variant="ghost"
            onClick={() => setAll(true)}
            disabled={shown === messages.length}
          >
            Show full conversation
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setAll(false)
              setCount(1)
              setRun((v) => v + 1)
            }}
          >
            <RotateCcw />
            Replay
          </Button>
        </div>
      </LandingSurface>
    </section>
  )
}

function FollowUp({ kind }: { kind: "Jira" | "Confluence" }) {
  const [done, setDone] = useState(false)
  const label = kind === "Jira" ? "Create Jira ticket" : "Update Confluence"
  return (
    <Dialog>
      <DialogTrigger disabled={done} render={<Button variant="outline" />}>
        {done ? kind + " demo confirmed" : label}
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{label}</DialogTitle>
        <DialogDescription>Local preview · Release planning</DialogDescription>
        <strong>
          {kind === "Jira"
            ? "Reschedule the approval step"
            : "Release scope · Approval step"}
        </strong>
        <p>{proposed}</p>
        <p>Approved version: {versionName}</p>
        <p>Source: client email forwarded by Maya.</p>
        <DialogClose render={<Button />} onClick={() => setDone(true)}>
          Confirm demo action
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}

export function ReleaseStory() {
  const [approved, setApproved] = useState(false)
  const [view, setView] = useState("change")
  return (
    <>
      <ForwardedEmail approved={approved} />
      <TeamChat approved={approved} selectVersion={setView} />
      <section id="history" className={releaseSection}>
        <div className={releaseCopy}>
          <h2 className={landingSectionHeading}>Review it once. Keep the team in sync.</h2>
          <p className={landingBody}>
            Maya checks the source and approves the wording. Developers can see
            exactly what changed and acting on it is a separate decision.
          </p>
        </div>
        <Arrival>
          <LandingSurface>
            <div className={panelTitle}>
              <FileText /> Project requirements <small>Example document</small>
            </div>
            <Tabs
              value={view}
              onValueChange={(value) => setView(String(value))}
              className="grid grid-cols-[minmax(0,1fr)_minmax(8.5rem,32%)] gap-0 [@media(max-width:920px)]:flex [@media(max-width:920px)]:flex-col"
            >
              <aside className="col-start-2 row-start-1 border-l border-line bg-wash p-[.85rem] [@media(max-width:920px)]:order-2 [@media(max-width:920px)]:border-t [@media(max-width:920px)]:border-l-0">
                <strong className="flex items-center gap-[.45rem] text-[.82rem]">
                  <History size={16} />
                  Version history
                </strong>
                <TabsList
                  aria-label="Document history"
                  className="mt-[.8rem] grid h-auto! w-full gap-[.4rem] bg-transparent p-0 [@media(max-width:920px)]:flex [@media(max-width:920px)]:flex-wrap"
                >
                  <TabsTrigger value="change" className={historyTab}>
                    {approved ? versionName : "Suggested edit"}
                  </TabsTrigger>
                  <TabsTrigger value="original" className={historyTab}>
                    Original release scope
                  </TabsTrigger>
                </TabsList>
              </aside>
              <TabsContent value="change" className={docPage}>
                <small>
                  {approved ? "Approved by Maya" : "Awaiting Maya’s review"}
                </small>
                <h3 className={panelHeading + " mt-[.4rem] mb-3"}>Release scope</h3>
                {!approved && (
                  <p>
                    <del className="bg-rose text-red">{current}</del>
                  </p>
                )}
                <p>
                  <ins className="bg-mint text-mint-ink no-underline">{proposed}</ins>
                </p>
                <a href="#client-email" className={messageLink + " mt-[.65rem] inline-block"}>Source · Client email</a>
                {!approved && (
                  <Button
                    className={pineButton + " mt-4 block"}
                    onClick={() => setApproved(true)}
                  >
                    Approve change
                  </Button>
                )}
              </TabsContent>
              <TabsContent value="original" className={docPage}>
                <small>Original version</small>
                <h3 className={panelHeading + " mt-[.4rem] mb-3"}>Release scope</h3>
                <p>{current}</p>
              </TabsContent>
            </Tabs>
            {approved && (
              <div className="flex flex-wrap items-center gap-[.6rem] border-t border-line p-4">
                <p role="status" className="basis-full text-[.85rem]">Approved by Maya · Optional follow-ups</p>
                <FollowUp kind="Jira" />
                <FollowUp kind="Confluence" />
              </div>
            )}
          </LandingSurface>
        </Arrival>
      </section>
    </>
  )
}
