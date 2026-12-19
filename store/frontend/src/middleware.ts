import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ROLE_HOME, type Role } from "@/types/wms";

const ACCESS: Record<string, Role[]> = {
  "/owner": ["owner", "admin"],
  "/manager": ["manager", "admin", "owner"],
  "/supervisor": ["supervisor", "inventory_staff", "manager", "admin", "owner"],
  "/pos": ["cashier", "supervisor", "manager", "admin", "owner"],
  "/hrms": ["cashier", "inventory_staff", "supervisor", "manager", "admin", "owner"],
};

export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });

  const go = (path: string) => {
    const redirect = NextResponse.redirect(new URL(path, req.url));
    res.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };

  const path = req.nextUrl.pathname;
  const isPublic = path === "/login" || path === "/signup" || path === "/join" || path === "/auth/handoff";
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return isPublic ? res : go("/login");

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile) return isPublic ? res : go("/login?error=no-profile");

  const role = profile.role as Role;
  if (isPublic || path === "/") return go(ROLE_HOME[role] ?? "/pos");
  const rule = Object.entries(ACCESS).find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  return rule && !rule[1].includes(role) ? go(ROLE_HOME[role] ?? "/pos") : res;
}

export const config = { matcher: ["/((?!api|_next|favicon.ico|manifest.json|icon.svg).*)"] };
