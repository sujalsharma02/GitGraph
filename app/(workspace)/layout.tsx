import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ConnectGitHubButton } from "@/components/connect-github-button";
import { ThemeControl } from "@/components/theme-control";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";

// Signed-in users always work under an active organization (/start resolves one
// on first sign-in). Signed-out visitors stay in guest mode for public repos.
export default async function WorkspaceLayout({ children }: LayoutProps<"/">) {
  const { userId, orgId } = await auth();
  if (userId && !orgId) redirect("/start");

  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-9 shrink-0 items-center gap-3 border-b border-line bg-surface px-3">
        <span className="font-mono text-xs font-semibold tracking-tight">GITGRAPH</span>
        <span className="text-line">/</span>
        {userId ? (
          <OrganizationSwitcher
            hidePersonal
            afterSelectOrganizationUrl="/"
            afterCreateOrganizationUrl="/"
            afterLeaveOrganizationUrl="/start"
          />
        ) : (
          <span className="font-mono text-xs text-fg-muted">Guest mode</span>
        )}
        <div className="ml-auto flex items-center gap-3">
          {userId ? (
            <>
              <ConnectGitHubButton variant="header" />
              <ThemeControl initial={theme} />
              <UserButton />
            </>
          ) : (
            <>
              <ThemeControl initial={theme} />
              <Link
                href="/sign-in"
                className="flex h-6 items-center rounded border border-line bg-canvas px-2 text-xs text-fg transition-colors hover:border-fg-muted"
              >
                Sign in
              </Link>
              <Link
                href="/sign-up"
                className="flex h-6 items-center rounded bg-accent px-2 text-xs font-medium text-accent-fg"
              >
                Sign up
              </Link>
            </>
          )}
        </div>
      </header>
      <main className="flex min-h-0 flex-1 flex-col">{children}</main>
    </div>
  );
}
