import {
  LayoutDashboard,
  Mail,
  Users,
  Ticket,
  UserCog,
  BarChart2,
  GaugeCircle,
  CalendarDays,
  // UsersRound, // Hidden - not in use
  UserCheck,
  Clock,
  // BarChart3,    // Hidden - Reports not in use
  FileBarChart,
  FolderKanban,
  ListChecks,
  Server,
  Sparkles,
  Package,
  Target,
  Wrench,
  Database,
  Hash,
  Building2,
  Layers,
  Globe,
  Factory,
  Star,
  Briefcase,
  Building,
  CalendarClock,
  PhoneCall,
  CheckSquare,
  SquareKanban,
  CalendarHeart,
  Plane,
  ClipboardCheck,
  Wallet,
  FileText,
  MessageSquareText,
  MessageCircle,
  Contact,
  Home,
  Megaphone,
  ClipboardList,
  Send,
  Share2,
  FlaskConical,
  GitBranch,
  FileSignature,
  Tags,
  KeyRound,
  ScrollText,
  Settings2,
  HandCoins,
  BellRing,
  FileStack,
  Landmark,
  Banknote,
} from "lucide-react";
import type { Access } from "@/redux/hooks/useAccess";
import type { ModuleKey } from "@/types/auth.types";

const MODULES_GROUP = {
  name: "Modules",
  icon: Layers,
  isGroup: true as const,
  children: [
    { name: "Categories", path: "/categories", icon: FolderKanban },
    { name: "Environments", path: "/environments", icon: Server },
    { name: "Customized Solutions", path: "/customized-solutions", icon: Sparkles },
    { name: "Departments", path: "/departments", icon: Building2 },
    { name: "Product Types", path: "/product-types", icon: Package },
    { name: "Service Types", path: "/service-types", icon: Wrench },
    { name: "Modules", path: "/modules", icon: Target },
    { name: "ERP Types", path: "/erp-types", icon: Database },
    { name: "Version Numbers", path: "/version-numbers", icon: Hash },
    { name: "Sources", path: "/sources", icon: Globe },
    { name: "Companies", path: "/companies", icon: Building },
  ],
};

// TeleSales setup lookups — admin-managed lists that feed the lead form
// (Industry Sector, and future lead setup fields). Shown as a collapsible
// "Modules" tab inside every TeleSales sidebar variant.
const TELE_SALES_MODULES_GROUP = {
  name: "Modules",
  icon: Layers,
  isGroup: true as const,
  children: [
    { name: "Industry Sectors", path: "/industry-sectors", icon: Factory },
    { name: "Countries", path: "/countries", icon: Globe },
    { name: "Business Classifications", path: "/business-classifications", icon: Briefcase },
  ],
};

// Product catalog — the products, collateral and templates behind the lead page's
// Sales Assistant. Every tele-sales role can browse; admins manage.
const PRODUCT_CATALOG_GROUP = {
  name: "Product Catalog",
  icon: Sparkles,
  isGroup: true as const,
  children: [
    { name: "Products", path: "/tele-sales/products", icon: Package },
    { name: "Sales Documents", path: "/tele-sales/documents", icon: FileText },
    { name: "Templates", path: "/tele-sales/templates", icon: MessageSquareText },
    { name: "Company Profile", path: "/tele-sales/company-profile", icon: Building },
  ],
};

// Consultant/Admin: one list + dashboard per ticket type — /tickets (Customer),
// Internal, and R&D (only for admins + the R&D department: `requiresRnd`).
const SERVICES_GROUP = {
  name: "Services",
  icon: Ticket,
  isGroup: true as const,
  children: [
    { name: "Tickets", path: "/tickets", icon: Ticket },
    { name: "Emails", path: "/tickets/emails", icon: Mail },
    { name: "Projects", path: "/projects", icon: FolderKanban },
    { name: "Meetings/Visit report", path: "/meetings", icon: CalendarDays },
  ],
};

// Our own work, kept apart from the customer Services: internal tickets (Grow
// Path's own requests) and R&D (only for the R&D department, see requiresRnd).
const INTERNAL_GROUP: NavLink = {
  name: "Internal",
  icon: Home,
  isSubGroup: true,
  children: [
    { name: "Internal Tickets", path: "/tickets/internal", icon: Home },
    { name: "Internal Dashboard", path: "/dashboard/internal", icon: LayoutDashboard },
  ],
};

const RND_GROUP: NavLink = {
  name: "R&D",
  icon: FlaskConical,
  isSubGroup: true,
  requiresRnd: true,
  children: [
    { name: "R&D Tickets", path: "/tickets/rnd", icon: FlaskConical },
    { name: "R&D Dashboard", path: "/dashboard/rnd", icon: LayoutDashboard },
  ],
};

// Customer: /tickets excludes project & meeting tickets
const SERVICES_GROUP_CUSTOMER = {
  name: "Services",
  icon: Ticket,
  isGroup: true as const,
  children: [
    { name: "Tickets", path: "/tickets?excludeServiceTypeNames=Project&excludeCategoryNames=Online Meeting,On Site Meeting", icon: Ticket },
    { name: "Projects", path: "/projects", icon: FolderKanban },
    { name: "Meetings/Visit report", path: "/meetings", icon: CalendarDays },
  ],
};

// Meeting Book — shared calendar for booking and tracking meetings with
// customers and leads. Staff can book; customers see their own meetings.
const MEETING_BOOK_LINK = { name: "Meeting Book", path: "/calendar", icon: CalendarDays };
// The employee's landing page (replaces the old profile page).
const MY_HOME_LINK = { name: "My Home", path: "/home", icon: Home };
// Every change employees made (who, day, what, ticket, duration) — employees only.
const USER_LOG_LINK = { name: "User Log", path: "/user-log", icon: ScrollText };
// WhatsApp — each employee links their own number and chats by mobile number.
const WHATSAPP_LINK = { name: "WhatsApp", path: "/whatsapp", icon: MessageCircle };

// Customer links — built dynamically based on role
const buildCustomerLinks = (customerRole?: string | null) => {
  const links: any[] = [
    { name: "Dashboard", path: "/", icon: LayoutDashboard },
    SERVICES_GROUP_CUSTOMER,
    MEETING_BOOK_LINK,
  ];
  if (customerRole === "company_admin") {
    links.push({ name: "Manage Users", path: "/company-users", icon: Users });
  }
  return links;
};


// ── Employee navigation ───────────────────────────────────────────────────────
//
// Every entry is tagged with the MODULE that opens it and, optionally, the
// minimum ROLE that may see it. The sidebar is then just a filter over this
// list against useAccess() — there is no per-role link set to keep in sync,
// and granting someone a module in their profile shows the matching group
// without touching this file. Children are filtered the same way, so a group
// can hold manager-only items.

type NavRank = "manager" | "admin";

export interface NavLink {
  name: string;
  path?: string;
  icon: any;
  isGroup?: true;
  isSubGroup?: true;
  children?: NavLink[];
  /** Minimum rank to see this link (undefined = anyone with the module). */
  minRole?: NavRank;
  /** Extra module this one link needs, inside a group others can open too. */
  module?: ModuleKey;
  /** Also shown, without `module`, to anyone of at least this rank. */
  orMinRole?: NavRank;
  /** Only for who may see R&D tickets (admins + the R&D department). */
  requiresRnd?: true;
}

/** Facts beyond useAccess() that decide links — loaded from the API. */
export interface NavFlags {
  canSeeRnd: boolean;
}

interface NavEntry {
  /** The module that unlocks this entry; "any" = every employee. */
  module: ModuleKey | "any";
  minRole?: NavRank;
  /** Also shown, without the module, to anyone of at least this rank. */
  orMinRole?: NavRank;
  link: NavLink;
}

// Lookups and configuration of the ticketing module (categories, SLA, working
// hours…). A sub-menu of Ticketing, shown only to holders of the admin module.
const TICKETING_CONFIG_GROUP: NavLink = {
  name: "Ticketing Setup",
  icon: Layers,
  isSubGroup: true,
  module: "admin",
  children: [
    ...MODULES_GROUP.children,
    { name: "Working Hours", path: "/working-hours", icon: CalendarClock },
    { name: "R&D Settings", path: "/ticket-settings", icon: FlaskConical, minRole: "admin" },
    { name: "Status Flow", path: "/ticket-settings/status-flow", icon: GitBranch, minRole: "admin" },
  ],
};

const TICKETING_GROUP: NavLink = {
  name: "Ticketing",
  icon: Ticket,
  isGroup: true,
  children: [
    { name: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
    {
      name: "Customers",
      icon: Users,
      isSubGroup: true,
      children: [
        { name: "Customers", path: "/customers", icon: Users },
        { name: "Customer Summary", path: "/customers/summary", icon: BarChart2 },
        {
          name: "Reports",
          icon: FileBarChart,
          isSubGroup: true,
          children: [
            { name: "Weekly Report", path: "/consultant-reports/weekly", icon: CalendarDays, minRole: "admin" },
            { name: "Weekly Hours", path: "/consultants/weekly-hours", icon: CalendarClock },
          ],
        },
      ],
    },
    { ...SERVICES_GROUP, isGroup: undefined, isSubGroup: true },
    INTERNAL_GROUP,
    RND_GROUP,
    TICKETING_CONFIG_GROUP,
  ],
};

// Work performance of the ticketing staff — tasks and evaluations. Lives
// in the HR menu but stays a ticketing feature: only the tickets module sees it.
const PERFORMANCE_GROUP: NavLink = {
  name: "Performance",
  icon: GaugeCircle,
  isSubGroup: true,
  module: "tickets",
  children: [
    { name: "My Tasks", path: "/profile?view=tasks", icon: ListChecks },
    { name: "My Evaluation", path: "/consultants/evaluation/me", icon: GaugeCircle },
    { name: "Evaluations", path: "/consultants/evaluations", icon: BarChart2, minRole: "admin" },
  ],
};

const TELE_SALES_GROUP: NavLink = {
  name: "TeleSales",
  icon: PhoneCall,
  isGroup: true,
  children: [
    { name: "Dashboard", path: "/tele-sales", icon: LayoutDashboard },
    { name: "Data", path: "/tele-sales/data", icon: Database },
    { name: "Leads", path: "/tele-sales/leads", icon: PhoneCall },
    { name: "Opportunities", path: "/tele-sales/opportunities", icon: Star },
    { name: "Recent Calls", path: "/tele-sales/calls/recent", icon: Clock },
    { name: "Email Management", path: "/tele-sales/emails", icon: Mail },
    { name: "Email Campaigns", path: "/tele-sales/campaigns", icon: Send },
    { ...PRODUCT_CATALOG_GROUP, isGroup: undefined, isSubGroup: true },
    {
      name: "Modules",
      icon: Layers,
      isSubGroup: true,
      children: TELE_SALES_MODULES_GROUP.children,
    },
  ],
};

const TASKS_GROUP: NavLink = {
  name: "Tasks",
  icon: CheckSquare,
  isGroup: true,
  children: [
    { name: "Dashboard", path: "/tasks/dashboard", icon: LayoutDashboard },
    { name: "My Tasks", path: "/tasks/my", icon: UserCheck },
    { name: "All Tasks", path: "/tasks", icon: ListChecks },
    { name: "Task Emails", path: "/tasks/emails", icon: Mail },
    { name: "Create Task", path: "/tasks/create", icon: CheckSquare },
    { name: "Task Categories", path: "/task-categories", icon: FolderKanban, minRole: "manager" },
    { name: "Reports", path: "/tasks/reports", icon: BarChart2 },
  ],
};

const DEVELOPMENT_GROUP: NavLink = {
  name: "Development",
  icon: SquareKanban,
  isGroup: true,
  children: [
    { name: "Boards", path: "/development", icon: SquareKanban },
  ],
};

// Marketing — customer satisfaction surveys (CSP), the email campaign and
// Social Media (Social Pulse: results per post, pulled monthly).
const MARKETING_GROUP: NavLink = {
  name: "Marketing",
  icon: Megaphone,
  isGroup: true,
  children: [
    { name: "CSP", path: "/marketing/csp", icon: ClipboardList },
    { name: "Email Campaign", path: "/marketing/email-campaign", icon: Send },
    { name: "Social Media", path: "/marketing/social-media", icon: Share2 },
  ],
};

// Proposals — business proposals built from tele-sales opportunities, and the
// shared price list (sales managers and admins edit it; the API enforces that).
const PROPOSALS_GROUP: NavLink = {
  name: "Proposals",
  icon: FileSignature,
  isGroup: true,
  children: [
    { name: "Proposals", path: "/proposals", icon: FileSignature },
    { name: "Price List", path: "/proposals/price-list", icon: Tags, minRole: "manager" },
  ],
};

// Credentials Vault — stored client and company sign-ins, sending them by email
// (every send logged) and the setup lists. Settings is admin-only; the API
// enforces it.
const VAULT_GROUP: NavLink = {
  name: "Credentials Vault",
  icon: KeyRound,
  isGroup: true,
  children: [
    { name: "Dashboard", path: "/vault", icon: LayoutDashboard },
    { name: "Accounts", path: "/vault/accounts", icon: KeyRound },
    { name: "Send Credentials", path: "/vault/send", icon: Send },
    { name: "Send Log", path: "/vault/log", icon: ScrollText },
    { name: "Settings", path: "/vault/settings", icon: Settings2, minRole: "admin" },
  ],
};

// Grow Path Collect — contracts, collections, cheques and reminders.
// No role has the `collect` module by default; an admin ticks it per employee.
const COLLECT_GROUP: NavLink = {
  name: "Grow Path Collect",
  icon: Landmark,
  isSubGroup: true,
  module: "collect",
  children: [
    { name: "Monthly Analysis", path: "/finance/collect/analytics", icon: BarChart2 },
    { name: "Backlog (Contracts)", path: "/finance/collect/backlog", icon: FileStack },
    { name: "Collection", path: "/finance/collect/collection", icon: HandCoins },
    { name: "Signatures & Cheques", path: "/finance/collect/signatures", icon: FileSignature },
    { name: "Reminders", path: "/finance/collect/reminders", icon: BellRing },
    { name: "Settings", path: "/finance/collect/settings/general", icon: Settings2 },
  ],
};

// Finance — money matters, starting with Grow Path Collect. The group shows
// for holders of the `collect` module.
const FINANCE_GROUP: NavLink = {
  name: "Finance",
  icon: Banknote,
  isGroup: true,
  children: [COLLECT_GROUP],
};

// HR menu — the employee directory (with the confidential HR file for HR and
// admins), teams, leave approvals and balances, plus ticketing Performance.
// Every link says who sees it; the group shows when any link survives, so a
// consultant without the HR module still finds Performance here. The directory
// and everyone's balances are for admins and HR only; others use My Balance and
// their profile.
const HR_GROUP: NavLink = {
  name: "HR",
  icon: Contact,
  isGroup: true,
  children: [
    { name: "Employees", path: "/hr/employees", icon: UserCog, module: "hr" },
    { name: "Teams", path: "/hr/teams", icon: Globe, module: "hr" },
    { name: "Approvals", path: "/employee-requests/approvals", icon: ClipboardCheck, minRole: "manager" },
    { name: "Balances", path: "/employee-requests/balances", icon: Wallet, module: "hr" },
    PERFORMANCE_GROUP,
  ],
};

const MY_REQUESTS_GROUP: NavLink = {
  name: "My Requests",
  icon: CalendarHeart,
  isGroup: true,
  children: [
    { name: "My Requests", path: "/employee-requests", icon: Plane },
    { name: "My Balance", path: "/employee-requests/balances", icon: Wallet },
  ],
};

const EMPLOYEE_NAV: NavEntry[] = [
  { module: "any", link: MY_HOME_LINK },
  { module: "any", link: MEETING_BOOK_LINK },
  { module: "whatsapp", link: WHATSAPP_LINK },
  { module: "tickets", link: TICKETING_GROUP },
  { module: "telesales", link: TELE_SALES_GROUP },
  { module: "proposals", link: PROPOSALS_GROUP },
  { module: "tasks", link: TASKS_GROUP },
  { module: "development", link: DEVELOPMENT_GROUP },
  { module: "marketing", link: MARKETING_GROUP },
  { module: "vault", link: VAULT_GROUP },
  { module: "collect", link: FINANCE_GROUP },
  { module: "any", link: HR_GROUP },
  { module: "any", link: MY_REQUESTS_GROUP },
  // Admins and managers only (the API enforces it too); never customers
  { module: "any", link: USER_LOG_LINK, minRole: "manager" },
];

const rankOk = (minRole: NavRank | undefined, access: Access) => {
  if (!minRole) return true;
  if (minRole === "admin") return access.isAdmin;
  return access.isManagerOrAdmin;
};

/** Drop links the caller may not see, recursing into groups; drop empty groups. */
const pruneLink = (link: NavLink, access: Access, flags: NavFlags): NavLink | null => {
  if (!rankOk(link.minRole, access)) return null;
  if (link.module && !access.hasModule(link.module) && !(link.orMinRole && rankOk(link.orMinRole, access))) return null;
  if (link.requiresRnd && !flags.canSeeRnd) return null;
  if (!link.children) return link;
  const children = link.children
    .map((c) => pruneLink(c, access, flags))
    .filter((c): c is NavLink => c !== null);
  if (!children.length) return null;
  return { ...link, children };
};

export const buildEmployeeLinks = (access: Access, flags: NavFlags = { canSeeRnd: false }): NavLink[] => {
  const seen = new Set<string>();
  const out: NavLink[] = [];
  for (const entry of EMPLOYEE_NAV) {
    const byRank = entry.orMinRole !== undefined && rankOk(entry.orMinRole, access);
    if (entry.module !== "any" && !access.hasModule(entry.module) && !byRank) continue;
    if (!rankOk(entry.minRole, access)) continue;
    const link = pruneLink(entry.link, access, flags);
    if (!link) continue;
    // Two groups may legitimately offer the same page (Balances for a manager
    // under both Employees and My Requests); the first one wins.
    if (link.children) {
      link.children = link.children.filter((c) => {
        if (!c.path) return true;
        if (seen.has(c.path)) return false;
        seen.add(c.path);
        return true;
      });
      if (!link.children.length) continue;
    }
    out.push(link);
  }
  return out;
};

/** The sidebar for the current user: customers get theirs, employees are filtered by module and rank. */
// Typed loosely on purpose: the sidebar components model links as a
// discriminated union that NavLink (a single shape) satisfies at runtime.
export const getRouterLinks = (access: Access, customerRole?: string | null, flags?: NavFlags): any[] => {
  if (access.isCustomer) return buildCustomerLinks(customerRole);
  if (access.isEmployee) return buildEmployeeLinks(access, flags);
  return [];
};
