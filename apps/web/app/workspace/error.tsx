"use client"

import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { workspacePageFrame } from "./workspace-skeletons"

export default function WorkspaceError({ reset }: { reset: () => void }) {
  return <div className={workspacePageFrame}>
    <Card role="alert" className="max-w-lg rounded-[var(--radius)] border border-border">
      <CardHeader><CardTitle>Couldn’t load this page</CardTitle></CardHeader>
      <CardContent className="grid justify-items-start gap-4">
        <p className="text-muted-foreground">Try loading it again.</p>
        <Button onClick={reset} className="min-h-11">Try again</Button>
      </CardContent>
    </Card>
  </div>
}
