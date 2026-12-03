export type PageId =
  | 'home'
  | 'buy'
  | 'sell'
  | 'post-listing'
  | 'vehicle-details'
  | 'comparison'
  | 'auction'
  | 'wallet'
  | 'listing-alerts'
  | 'auction-detail'
  | 'auction-profile'
  | 'auction-detail-preview'
  | 'instant-sale'
  | 'special-sale'
  | 'favorites'
  | 'brands'
  | 'brand-detail'
  | 'dealerships'
  | 'dealership-detail'
  | 'galleries'
  | 'gallery-detail'
  | 'services'
  | 'ownership-transfer'
  | 'transportation'
  | 'inspection'
  | 'consultation'
  | 'videos'
  | 'blog'
  | 'article-detail'
  | 'video-detail'
  | 'faq'
  | 'about'
  | 'contact'
  | 'login'
  | 'register'
  | 'forgot-password'
  | 'account-type'
  | 'buyer-dashboard'
  | 'seller-dashboard'
  | 'gallery-dashboard'
  | 'agency-dashboard'
  | 'expert-dashboard'
  | 'admin-dashboard'
  | 'smart-id-dashboard'
  | 'tariffs'
  | 'org-panel'
  | 'smart-id'
  | 'terms'
  | 'privacy'
  | 'newsletter-unsubscribe';

export interface RouteLocation {
  page: PageId;
  data: Record<string, unknown> | null;
}

export const allPageIds: PageId[] = [
  'home', 'buy', 'sell', 'post-listing', 'vehicle-details', 'comparison',
  'auction', 'wallet', 'listing-alerts', 'auction-detail', 'auction-profile', 'auction-detail-preview', 'instant-sale', 'special-sale', 'favorites', 'brands', 'brand-detail',
  'dealerships', 'dealership-detail', 'galleries', 'gallery-detail', 'services',
  'ownership-transfer', 'transportation', 'inspection', 'consultation', 'videos',
  'blog', 'article-detail', 'video-detail', 'faq', 'about', 'contact', 'login',
  'register', 'forgot-password', 'account-type', 'buyer-dashboard',
  'seller-dashboard', 'gallery-dashboard', 'agency-dashboard', 'expert-dashboard',
  'admin-dashboard', 'smart-id-dashboard', 'tariffs', 'org-panel', 'smart-id', 'terms', 'privacy', 'newsletter-unsubscribe',
];

const staticPaths: Record<PageId, string> = {
  home: '/',
  buy: '/cars',
  sell: '/sell',
  'post-listing': '/sell',
  'vehicle-details': '/cars',
  comparison: '/compare',
  auction: '/auctions',
  wallet: '/wallet',
  'listing-alerts': '/alerts',
  'auction-detail': '/auctions',
  'auction-profile': '/auctions',
  'auction-detail-preview': '/auctions/preview',
  'instant-sale': '/instant-sale',
  'special-sale': '/special-sale',
  favorites: '/favorites',
  brands: '/brands',
  'brand-detail': '/brands',
  dealerships: '/agencies',
  'dealership-detail': '/agencies',
  galleries: '/galleries',
  'gallery-detail': '/galleries',
  services: '/services',
  'ownership-transfer': '/services/ownership-transfer',
  transportation: '/services/transportation',
  inspection: '/services/inspection',
  consultation: '/services/consultation',
  videos: '/videos',
  blog: '/magazine',
  'article-detail': '/magazine',
  'video-detail': '/videos',
  faq: '/faq',
  about: '/about',
  contact: '/contact',
  login: '/login',
  register: '/register',
  'forgot-password': '/forgot-password',
  'account-type': '/account-type',
  'buyer-dashboard': '/dashboard/buyer',
  'seller-dashboard': '/dashboard/seller',
  'gallery-dashboard': '/dashboard/gallery',
  'agency-dashboard': '/dashboard/agency',
  'expert-dashboard': '/dashboard/expert',
  'admin-dashboard': '/dashboard/admin',
  'smart-id-dashboard': '/dashboard/smart-id',
  tariffs: '/pricing',
  'org-panel': '/organization',
  'smart-id': '/smart-id',
  terms: '/terms',
  privacy: '/privacy',
  'newsletter-unsubscribe': '/newsletter/unsubscribe',
};

const dynamicOnlyPages = new Set<PageId>([
  'auction-detail',
  'auction-profile',
  'post-listing',
  'vehicle-details',
  'brand-detail',
  'dealership-detail',
  'gallery-detail',
  'article-detail',
  'video-detail',
]);

const pathPages = new Map<string, PageId>([
  ...Object.entries(staticPaths)
    .filter(([page]) => !dynamicOnlyPages.has(page as PageId))
    .map(([page, path]) => [path, page as PageId] as const),
  ['/buy', 'buy'] as const,
  ['/auction', 'auction'] as const,
  ['/blog', 'blog'] as const,
  ['/dealerships', 'dealerships'] as const,
]);

const registrationTypes = new Set(['buyer', 'seller', 'gallery', 'agency']);

// Keys are existing tab IDs; values are the public URL segments.
export const dashboardSections: Partial<Record<PageId, Record<string, string>>> = {
  'buyer-dashboard': { dashboard: '', saved: 'favorites', auctions: 'auctions', compare: 'compare', history: 'history', reports: 'complaints', requests: 'requests', messages: 'messages', notifications: 'notifications', referral: 'referral', 'role-change': 'role-change', settings: 'settings' },
  'seller-dashboard': { dashboard: '', auctions: 'auctions', 'smart-garage': 'smart-garage', listings: 'listings', subscription: 'subscription', visits: 'visits', inspections: 'requests', stats: 'stats', messages: 'messages', referral: 'referral', settings: 'settings' },
  'gallery-dashboard': { vehicles: '', auctions: 'auctions', reviews: 'reviews', visits: 'visits', requests: 'requests', messages: 'messages', add: 'add', team: 'team', subscription: 'subscription', stats: 'stats', settings: 'settings', referral: 'referral' },
  'agency-dashboard': { vehicles: '', auctions: 'auctions', reviews: 'reviews', visits: 'visits', requests: 'requests', messages: 'messages', add: 'add', team: 'team', subscription: 'subscription', stats: 'stats', settings: 'settings', referral: 'referral' },
  'expert-dashboard': { missions: '', referral: 'referral', settings: 'settings' },
  'smart-id-dashboard': { queue: '', records: 'records', referral: 'referral', settings: 'settings' },
  'admin-dashboard': { dashboard: '', users: 'users', listings: 'listings', catalog: 'catalog', dealers: 'dealers', galleries: 'galleries', reviews: 'reviews', auctions: 'auctions', services: 'services', transfers: 'transfers', inspections: 'inspections', reports: 'reports', jobs: 'jobs', complaints: 'complaints', support: 'support', 'role-requests': 'role-requests', newsletter: 'newsletter', broadcasts: 'broadcasts', 'payment-gateways': 'payment-gateways', plans: 'plans', 'privacy-requests': 'privacy-requests', referral: 'referral', content: 'content', 'homepage-slides': 'homepage-slides', magazine: 'magazine', settings: 'settings' },
  'org-panel': { dashboard: '', listings: 'listings', businesses: 'businesses', cases: 'cases', permits: 'permits', reports: 'reports', referral: 'referral', settings: 'settings' },
};

export function dashboardSection(page: PageId, value: unknown): string {
  const sections = dashboardSections[page] ?? {};
  return typeof value === 'string' && Object.hasOwn(sections, value)
    ? value : Object.keys(sections)[0] ?? '';
}

function cleanPathname(pathname: string): string {
  const decoded = pathname || '/';
  if (decoded === '/') return '/';
  return `/${decoded.split('/').filter(Boolean).join('/')}`;
}

function decodedSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function addValue(params: URLSearchParams, key: string, value: unknown): void {
  if (value === undefined || value === null || value === '') return;
  params.append(key, String(value));
}

const buyFilterFields = [
  'plateType', 'singleBrand', 'model', 'yearMin', 'yearMax', 'priceMin', 'priceMax',
  'mileageMin', 'mileageMax', 'body', 'color', 'transmission', 'fuel', 'condition',
  'sellerType', 'instantSale', 'specialSale', 'inspected', 'sortBy', 'page',
] as const;

function buildBuyQuery(data: Record<string, unknown>, params: URLSearchParams): void {
  addValue(params, 'q', data.search);
  const brands = Array.isArray(data.brands) ? data.brands : [];
  const bodyTypes = Array.isArray(data.bodyTypes)
    ? data.bodyTypes
    : data.bodyType ? [data.bodyType] : [];
  brands.forEach((value) => addValue(params, 'brand', value));
  bodyTypes.forEach((value) => addValue(params, 'body', value));
  addValue(params, 'city', data.city);
  addValue(params, 'price', data.priceRange);
  addValue(params, 'year', data.yearRange);
  addValue(params, 'mileage', data.mileageRange);
  addValue(params, 'min_price', data.minPrice);
  addValue(params, 'max_price', data.maxPrice);
  const filters = data.listingFilters;
  if (filters && typeof filters === 'object') {
    for (const key of buyFilterFields) addValue(params, key === 'body' ? 'bodyFilter' : key, (filters as Record<string, unknown>)[key]);
  }
}

export function buildPageUrl(page: PageId, data: Record<string, unknown> = {}): string {
  let pathname = staticPaths[page];
  const segment = (value: unknown) => encodeURIComponent(String(value));
  const sectionSlug = dashboardSections[page]?.[dashboardSection(page, data.section ?? data.tab)];
  if (sectionSlug) pathname += `/${sectionSlug}`;

  if (page === 'vehicle-details' && data.vehicleId) pathname = `/cars/${segment(data.vehicleId)}`;
  if (page === 'auction-detail' && isAuctionId(data.auctionId)) pathname = `/auctions/${data.auctionId}`;
  if (page === 'auction-profile' && isAuctionId(data.userId)) pathname = `/auctions/profiles/${data.userId}`;
  if (page === 'sell' && data.vehicleId) pathname = `/cars/${segment(data.vehicleId)}/edit`;
  if (page === 'brand-detail' && data.brandSlug) pathname = `/brands/${segment(data.brandSlug)}`;
  if (page === 'dealership-detail' && data.businessSlug) pathname = `/agencies/${segment(data.businessSlug)}`;
  if (page === 'gallery-detail' && data.businessSlug) pathname = `/galleries/${segment(data.businessSlug)}`;
  const videoSlug = data.videoSlug ?? data.videoId;
  const articleSlug = data.articleSlug ?? data.articleId;
  if (page === 'video-detail' && videoSlug) pathname = `/videos/${segment(videoSlug)}`;
  if (page === 'article-detail' && articleSlug) pathname = `/magazine/${segment(articleSlug)}`;

  const params = new URLSearchParams();
  if (page === 'wallet' || page === 'gallery-dashboard' || page === 'agency-dashboard') {
    if (['standard', 'pro', 'agency'].includes(String(data.tier))) addValue(params, 'tier', data.tier);
    if ([3, 6, 12].includes(Number(data.term))) addValue(params, 'term', data.term);
  }
  if (page === 'wallet' && Number.isInteger(Number(data.amount)) && Number(data.amount) >= 1000 && Number(data.amount) <= 100000000) addValue(params, 'amount', data.amount);
  if (page === 'wallet' && ['gallery-plan', 'agency-plan'].includes(String(data.returnTo))) addValue(params, 'return_to', data.returnTo);
  if (page === 'login' && (data.returnTo === 'tariffs' || data.returnTo === 'wallet' || data.returnTo === 'listing-alerts' || data.returnTo === 'smart-id')) addValue(params, 'return_to', data.returnTo);
  if (page === 'login' && data.returnTo === 'business-review' && typeof data.businessSlug === 'string' && data.businessSlug.length > 0 && data.businessSlug.length <= 220 && (data.kind === 'gallery' || data.kind === 'agency')) {
    addValue(params, 'return_to', 'business-review'); addValue(params, 'business', data.businessSlug); addValue(params, 'kind', data.kind);
  }
  if (page === 'login' && isAuctionId(data.auctionId)) addValue(params, 'auction', data.auctionId);
  if (page === 'smart-id' && data.intent === 'add') addValue(params, 'intent', 'add');
  if (page === 'buy') buildBuyQuery(data, params);
  if (page === 'newsletter-unsubscribe') addValue(params, 'token', data.token);
  if (['services', 'inspection'].includes(page)) addValue(params, 'listing', data.listingId);
  if (page === 'register') {
    if (registrationTypes.has(String(data.registrationType))) addValue(params, 'type', data.registrationType);
    addValue(params, 'ref', data.referralCode);
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

function buyData(params: URLSearchParams): Record<string, unknown> | null {
  const data: Record<string, unknown> = {};
  const assign = (key: string, value: string | null) => {
    if (value) data[key] = value;
  };
  assign('search', params.get('q'));
  assign('city', params.get('city'));
  assign('priceRange', params.get('price'));
  assign('yearRange', params.get('year'));
  assign('mileageRange', params.get('mileage'));
  const brands = params.getAll('brand').filter(Boolean);
  const bodyTypes = params.getAll('body').filter(Boolean);
  if (brands.length) data.brands = brands;
  if (bodyTypes.length) data.bodyTypes = bodyTypes;
  const minPrice = Number(params.get('min_price'));
  const maxPrice = Number(params.get('max_price'));
  if (params.has('min_price') && Number.isSafeInteger(minPrice) && minPrice >= 0) data.minPrice = minPrice;
  if (params.has('max_price') && Number.isSafeInteger(maxPrice) && maxPrice >= 0) data.maxPrice = maxPrice;
  const filters: Record<string, string> = {};
  for (const key of buyFilterFields) {
    const value = params.get(key === 'body' ? 'bodyFilter' : key);
    if (value !== null && value.length <= 100) filters[key] = value;
  }
  if (Object.keys(filters).length) data.listingFilters = filters;
  return Object.keys(data).length ? data : null;
}

export function parsePageLocation(pathname: string, search = ''): RouteLocation {
  const path = cleanPathname(pathname);
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const planChoice = {
    ...(['standard', 'pro', 'agency'].includes(params.get('tier') || '') ? { tier: params.get('tier') } : {}),
    ...([3, 6, 12].includes(Number(params.get('term'))) ? { term: Number(params.get('term')) } : {}),
  };
  for (const [pageValue, sections] of Object.entries(dashboardSections)) {
    const page = pageValue as PageId;
    const base = staticPaths[page];
    if (path === base) {
      const legacyTab = params.get('tab');
      return { page, data: legacyTab && Object.hasOwn(sections, legacyTab) ? { section: legacyTab } : null };
    }
    if (path.startsWith(`${base}/`)) {
      const slug = path.slice(base.length + 1);
      const section = Object.keys(sections).find(key => sections[key] === slug);
      // Unknown sections stay within the protected dashboard, at its default section.
      return { page, data: section ? { section, ...(['gallery-dashboard', 'agency-dashboard'].includes(page) && section === 'subscription' ? planChoice : {}) } : null };
    }
  }
  const dynamicRoutes: Array<[RegExp, PageId, string]> = [
    [/^\/auctions\/profiles\/([1-9][0-9]{0,18})$/, 'auction-profile', 'userId'],
    [/^\/auctions\/([1-9][0-9]{0,18})$/, 'auction-detail', 'auctionId'],
    [/^\/cars\/([^/]+)\/edit$/, 'sell', 'vehicleId'],
    [/^\/cars\/([^/]+)$/, 'vehicle-details', 'vehicleId'],
    [/^\/brands\/([^/]+)$/, 'brand-detail', 'brandSlug'],
    [/^\/(?:agencies|dealerships)\/([^/]+)$/, 'dealership-detail', 'businessSlug'],
    [/^\/galleries\/([^/]+)$/, 'gallery-detail', 'businessSlug'],
    [/^\/videos\/([^/]+)$/, 'video-detail', 'videoSlug'],
    [/^\/(?:magazine|blog)\/([^/]+)$/, 'article-detail', 'articleSlug'],
  ];
  for (const [pattern, page, key] of dynamicRoutes) {
    const match = path.match(pattern);
    if (match) return { page, data: { [key]: decodedSegment(match[1]) } };
  }

  const page = pathPages.get(path) || 'home';
  if (page === 'wallet') {
    const amount = Number(params.get('amount'));
    return { page, data: { ...(Number.isInteger(amount) && amount >= 1000 && amount <= 100000000 ? { amount } : {}), ...(['gallery-plan', 'agency-plan'].includes(params.get('return_to') || '') ? { returnTo: params.get('return_to'), ...planChoice } : {}) } };
  }
  const intent = params.get('intent') === 'add' ? { intent: 'add' } : {};
  const returnTo = params.get('return_to');
  if (page === 'login' && returnTo === 'business-review' && params.get('business') && params.get('business')!.length <= 220 && ['gallery', 'agency'].includes(params.get('kind') || '')) return { page, data: { returnTo, businessSlug: params.get('business'), kind: params.get('kind') } };
  if (page === 'login' && (returnTo === 'tariffs' || returnTo === 'wallet' || returnTo === 'listing-alerts' || returnTo === 'smart-id')) return { page, data: { returnTo } };
  const auctionId = params.get('auction');
  if (page === 'login' && isAuctionId(auctionId)) return { page, data: { auctionId } };
  if (page === 'smart-id' && intent.intent) return { page, data: intent };
  if (page === 'buy') return { page, data: buyData(params) };
  if (page === 'newsletter-unsubscribe') return { page, data: { token: params.get('token') || '' } };
  if (['services', 'inspection'].includes(page) && Number(params.get('listing')) > 0) return { page, data: { listingId: Number(params.get('listing')) } };
  if (page === 'register') {
    const type = params.get('type');
    const ref = params.get('ref');
    const data = {
      ...(type && registrationTypes.has(type) ? { registrationType: type } : {}),
      ...(ref ? { referralCode: ref } : {}),
    };
    return { page, data: Object.keys(data).length ? data : null };
  }
  return { page, data: null };
}

export function parseLegacyHash(hash: string): RouteLocation | null {
  const raw = hash.replace(/^#/, '');
  const [pageValue, query = ''] = raw.split('?');
  if (!allPageIds.includes(pageValue as PageId)) return null;
  const page = pageValue as PageId;
  const params = new URLSearchParams(query);
  const listingId = params.get('id');
  if (page === 'auction-detail' && isAuctionId(listingId)) return { page, data: { auctionId: listingId } };
  const businessSlug = params.get('slug');
  const brandSlug = params.get('brand') || params.get('slug');
  const videoSlug = params.get('video') || params.get('slug');
  const articleSlug = params.get('article') || params.get('slug');
  if (listingId && ['vehicle-details', 'sell'].includes(page)) return { page, data: { vehicleId: listingId } };
  if (businessSlug && ['gallery-detail', 'dealership-detail'].includes(page)) return { page, data: { businessSlug } };
  if (brandSlug && page === 'brand-detail') return { page, data: { brandSlug } };
  if (videoSlug && page === 'video-detail') return { page, data: { videoSlug } };
  if (articleSlug && page === 'article-detail') return { page, data: { articleSlug } };
  if (page === 'register') {
    const type = params.get('type');
    const ref = params.get('ref');
    const data = {
      ...(type && registrationTypes.has(type) ? { registrationType: type } : {}),
      ...(ref ? { referralCode: ref } : {}),
    };
    return { page, data: Object.keys(data).length ? data : null };
  }
  return { page, data: null };
}

function isAuctionId(value: unknown) {
  return /^[1-9][0-9]{0,18}$/.test(String(value));
}
