import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ROLE_HOME, type Role } from "@/types/wms";

// Module B: add its route prefixes and allowed roles here.
const ACCESS: Record<string, Role[]> = {
  "/gate": ["gate", "supervisor", "manager", "owner"],
  "/supervisor": ["supervisor", "manager", "owner"],
  "/manager": ["manager", "owner"],
  "/owner": ["owner"],
  "/labels": ["manager", "owner"],
  "/pos": ["cashier", "supervisor", "manager", "owner"],
  "/hrms": ["gate", "cashier", "supervisor", "manager", "owner"],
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
  const isPublic = path === "/login" || path === "/signup" || path === "/join";
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return isPublic ? res : go("/login");

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile) return isPublic ? res : go("/login?error=no-profile");

  const role = profile.role as Role;
  if (isPublic || path === "/") return go(ROLE_HOME[role]);
  const rule = Object.entries(ACCESS).find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  return rule && !rule[1].includes(role) ? go(ROLE_HOME[role]) : res;
}

export const config = { matcher: ["/((?!api|_next|favicon.ico|manifest.json|icon.svg).*)"] };
