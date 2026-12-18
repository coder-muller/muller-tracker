import { getRouteApi } from "@tanstack/react-router"
import {
  DEFAULT_ACTIVITY_METRIC,
  DEFAULT_ACTIVITY_RANGE,
  type ActivityMetric,
  type ActivityRange,
} from "api/admin-activity"

import {
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
} from "@workspace/ui/components/tabs"

import { PageHeader } from "@/components/workspaces/page-header"
import { ActivityPanel } from "./activity/activity-panel"
import { GithubPanel } from "./github-panel"
import { AccountsPanel } from "./accounts-panel"
import { AdminHeader } from "./admin-header"

const route = getRouteApi("/_authed/admin")

/**
 * /admin: the platform's accounts and its usage, across every workspace. The
 * tab and the activity period live in the URL. The panels swap at once with
 * the shell's fade, and only the open one is mounted: the activity panel
 * holds a live stream that must not run behind Contas.
 */
export function AdminPage() {
  const {
    tab,
    range = DEFAULT_ACTIVITY_RANGE,
    metric = DEFAULT_ACTIVITY_METRIC,
  } = route.useSearch()
  const navigate = route.useNavigate()

  function changeRange(next: ActivityRange) {
    void navigate({
      search: (prev) => ({
        ...prev,
        range: next === DEFAULT_ACTIVITY_RANGE ? undefined : next,
      }),
      replace: true,
    })
  }

  function changeMetric(next: ActivityMetric) {
    void navigate({
      search: (prev) => ({
        ...prev,
        metric: next === DEFAULT_ACTIVITY_METRIC ? undefined : next,
      }),
      replace: true,
    })
  }

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <AdminHeader />
      <main className="container mx-auto flex min-w-0 flex-1 animate-quiet-fade flex-col px-4 pt-8 pb-[max(4rem,env(safe-area-inset-bottom))] sm:px-6 md:pt-12">
        <PageHeader
          title="Admin"
          description="Contas e uso do app, de todos os workspaces."
        />
        <Tabs
          value={tab ?? "accounts"}
          onValueChange={(value) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                tab:
                  value === "activity" || value === "github"
                    ? value
                    : undefined,
              }),
            })
          }
          className="mt-8"
        >
          <TabsList aria-label="Seções do admin">
            <TabsTab value="accounts">Contas</TabsTab>
            <TabsTab value="activity">Atividade</TabsTab>
            <TabsTab value="github">GitHub</TabsTab>
          </TabsList>
          {/* Kept mounted so a search and "Mostrar mais" survive a look at
              Atividade; the accounts query never polls. */}
          <TabsPanel
            value="accounts"
            keepMounted
            className="animate-quiet-fade"
          >
            <AccountsPanel />
          </TabsPanel>
          <TabsPanel value="activity" className="animate-quiet-fade">
            <ActivityPanel
              range={range}
              metric={metric}
              onRangeChange={changeRange}
              onMetricChange={changeMetric}
            />
          </TabsPanel>
          <TabsPanel value="github" className="animate-quiet-fade">
            <GithubPanel />
          </TabsPanel>
        </Tabs>
      </main>
    </div>
  )
}
