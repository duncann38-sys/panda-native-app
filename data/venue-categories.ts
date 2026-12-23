export type DiscoveryCategory =
  | 'Indian'
  | 'Italian'
  | 'Chinese'
  | 'Spanish'
  | 'French'
  | 'British'
  | 'Japanese'
  | 'Mexican'
  | 'Meat'
  | 'Bar'
  | 'Thai'
  | 'Chicken'
  | 'Pizza'
  | 'Burgers'
  | 'Coffee'
  | 'Breakfast'
  | 'Brunch'
  | 'Lunch'
  | 'Bottomless'
  | 'Happy Hour & Deals'
  | 'Pubs'
  | 'Stays'
  | 'Dinner'
  | 'Drinks'
  | 'Sports'
  | 'Nightlife'
  | 'Shops'
  | 'Retail'
  | 'Places of Interest';

type GooglePlaceCategoryInput = {
  id?: string;
  name: string;
  type: string;
  primaryType?: string;
  types?: string[];
  sourceQueries?: string[];
  hasMusic?: boolean;
};

const SHOP_TYPES = new Set([
  'shop', 'retail',
  'asian_grocery_store', 'bakery', 'book_store', 'boutique',
  'clothing_store', 'womens_clothing_store', 'mens_clothing_store',
  'department_store', 'electronics_store', 'gift_shop',
  'home_goods_store', 'jewelry_store', 'shoe_store', 'sporting_goods_store', 'sportswear_store', 'bicycle_store',
  'furniture_store', 'florist', 'pet_store', 'hardware_store', 'barber_shop',
  'candy_store',
  'convenience_store',
  'corner_shop',
  'dessert_shop',
  'fashion_store',
  'food_store',
  'gas_station',
  'grocery',
  'grocery_store',
  'ice_cream_shop',
  'liquor_store',
  'local_store',
  'market',
  'little_supermarket',
  'mini_market',
  'mini_supermarket',
  'small_supermarket',
  'off-licence',
  'off-license',
  'off_licence',
  'off_license',
  'petrol_station',
  'service_station',
  'shopping_mall',
  'store',
  'supermarket',
  'wine_store',
]);

const FASHION_RETAIL_TYPES = new Set([
  'boutique', 'clothing_store', 'womens_clothing_store', 'mens_clothing_store',
  'department_store', 'fashion_store', 'jewelry_store', 'shoe_store',
  'shopping_mall', 'sporting_goods_store', 'sportswear_store',
]);
const FASHION_RETAIL_TEXT_SIGNAL =
  /\b(?:fashion|clothing|clothes|apparel|menswear|womenswear|footwear|shoes?|sneakers?|trainers?|sportswear|boutiques?|department stores?|shopping malls?|zara|h\s*&\s*m|uniqlo|primark|mango|cos|massimo dutti|selfridges|john lewis|river island|new look|marks\s*&\s*spencer|ralph lauren|hugo boss|adidas|nike|levi'?s)\b/i;
const SHOP_TEXT_SIGNAL =
  /\b(?:off[-\s]?licen[cs]e|liquor stores?|wine shops?|food\s*(?:&|and)\s*wine|newsagents?|corner shops?|mini[-\s]?(?:supermarkets?|markets?)|(?:small|little) supermarkets?|supermarkets?|grocer(?:y|ies)(?:\s+stores?)?|convenience stores?|baker(?:y|ies)|patisseries?|costcutter|spar|one stop|best[-\s]?one|budgens|bargain booze|family shopper|threshers|londis|nisa|tesco express|sainsbury'?s|co-op|little waitrose|m&s food|asda express|petrol station|gas station|shell|bp)\b/i;

const INTEREST_TYPES = new Set([
  'church', 'mosque', 'synagogue', 'hindu_temple', 'buddhist_temple', 'place_of_worship',
  'sculpture', 'memorial', 'castle',
  'amusement_center',
  'amphitheatre',
  'amusement_park',
  'aquarium',
  'art_gallery',
  'botanical_garden',
  'concert_hall',
  'cultural_landmark',
  'garden',
  'historical_landmark',
  'historical_place',
  'historic_landmark',
  'historic_site',
  'landmark',
  'library',
  'live_music_venue',
  'marina',
  'monument',
  'movie_theater',
  'museum',
  'national_park',
  'natural_feature',
  'observation_deck',
  'park',
  'performing_arts_theater',
  'plaza',
  'tourist_attraction',
  'visitor_center',
  'viewpoint',
  'zoo',
]);

const FOOD_SERVICE_TYPES = new Set([
  'bar',
  'bar_and_grill',
  'beer_garden',
  'breakfast_restaurant',
  'brewery',
  'brewery_taproom',
  'brewpub',
  'brunch_restaurant',
  'cafe',
  'coffee_shop',
  'dessert_restaurant',
  'fast_food_restaurant',
  'fine_dining_restaurant',
  'food_court',
  'hamburger_restaurant',
  'meal_delivery',
  'meal_takeaway',
  'night_club',
  'microbrewery',
  'pub',
  'restaurant',
  'sports_bar',
  'taproom',
  'wine_bar',
]);

const CUISINE_TYPES: Array<[DiscoveryCategory, string[]]> = [
  ['Indian', ['indian_restaurant']],
  ['Italian', ['italian_restaurant']],
  ['Chinese', ['chinese_restaurant']],
  ['Spanish', ['spanish_restaurant']],
  ['French', ['french_restaurant']],
  ['British', ['british_restaurant']],
  ['Japanese', ['japanese_restaurant', 'sushi_restaurant']],
  ['Mexican', ['mexican_restaurant']],
  ['Thai', ['thai_restaurant']],
  ['Pizza', ['pizza_restaurant']],
  ['Burgers', ['hamburger_restaurant']],
];

const CUISINE_QUERY_SIGNALS: Partial<Record<DiscoveryCategory, RegExp>> = {
  Indian: /\bindian\b/,
  Italian: /\bitalian\b/,
  Chinese: /\bchinese\b/,
  Spanish: /\bspanish\b|\btapas\b/,
  French: /\bfrench\b/,
  British: /\bbritish\b/,
  Japanese: /\bjapanese\b|\bsushi\b/,
  Mexican: /\bmexican\b/,
  Thai: /\bthai\b/,
  Pizza: /\bpizza\b/,
  Burgers: /\bburgers?\b/,
};

const OTHER_SPECIFIC_CUISINE_TYPES =
  /\b(?:portuguese|greek|korean|vietnamese|persian|iranian|moroccan|afghan|pakistani|ethiopian|caribbean|brazilian|peruvian|argentinian|indonesian|malaysian|filipino|nigerian|jamaican|sri lankan|nepalese|polish|german|russian|belgian|dutch)\b/;

const SPORTS_TYPES = new Set(['sports_complex', 'sports_pub', 'football_pub', 'rugby_pub', 'bowling_alley', 'sports_bar']);
const PUB_TYPES = new Set([
  'alehouse', 'beer_garden', 'brewery', 'brewery_taproom', 'brewpub', 'gastropub',
  'football_pub', 'inn', 'microbrewery', 'pub', 'public_house',
  'rugby_pub', 'sports_bar', 'sports_pub', 'taproom', 'tavern',
]);
const PUB_WITH_ROOMS_PLACE_IDS = new Set(['ChIJ7cDCPgIFdkgRc1iy60eGlLU']);
const STAY_TYPES = new Set([
  'bed_and_breakfast', 'guest_house', 'hostel', 'hotel', 'inn', 'lodging', 'motel',
  'resort_hotel', 'extended_stay_hotel', 'farmstay',
]);
const NIGHTLIFE_TYPES = new Set(['night_club', 'dance_hall', 'karaoke', 'bar_and_grill']);

function hasAny(types: Set<string>, candidates: Set<string>) {
  return [...types].some((type) => candidates.has(type));
}

function normalizeGooglePlaceType(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_');
}

export function classifyGooglePlace(input: GooglePlaceCategoryInput): {
  primary: 'Restaurant' | 'Bar' | 'Coffee' | 'Pub' | 'Stay' | 'Shop' | 'Place of Interest';
  categories: DiscoveryCategory[];
} {
  const placeTypes = new Set((input.types ?? []).map(normalizeGooglePlaceType));
  const knownPubWithRooms = Boolean(input.id && PUB_WITH_ROOMS_PLACE_IDS.has(input.id));
  const primaryType = normalizeGooglePlaceType(input.primaryType ?? input.types?.[0] ?? input.type ?? '');
  if (primaryType) placeTypes.add(primaryType);
  const typeText = input.type.toLowerCase();
  const normalized = `${input.name} ${typeText} ${(input.types ?? []).join(' ')}`.toLowerCase();
  const hasFoodServiceType = hasAny(placeTypes, FOOD_SERVICE_TYPES)
    || /(?:restaurant|cafe|coffee|bar|pub|night club|food court|takeaway)/.test(typeText);
  const hasPubAccommodationName = /\b(?:pubs? with rooms|pub accommodation)\b/.test(normalized);
  const isStay = hasAny(placeTypes, STAY_TYPES)
    || hasPubAccommodationName
    || (!hasFoodServiceType && /\b(?:hotel|motel|hostel|lodging|guest house|bed and breakfast|b\s*&\s*b|inn)\b/.test(normalized));
  const hasShopTextSignal = SHOP_TEXT_SIGNAL.test(`${input.name} ${typeText}`);
  const isFashionRetail = hasAny(placeTypes, FASHION_RETAIL_TYPES)
    || FASHION_RETAIL_TEXT_SIGNAL.test(`${input.name} ${typeText}`);
  const sourceText = (input.sourceQueries ?? []).join(' ').toLowerCase();
  const isGenericRestaurantType = primaryType === 'restaurant'
    || (!primaryType && placeTypes.has('restaurant'));
  const conflictingCuisineType = OTHER_SPECIFIC_CUISINE_TYPES.test(typeText)
    || Object.entries(CUISINE_QUERY_SIGNALS).some(([category, signal]) =>
      signal?.test(typeText) && !signal.test(sourceText) && category !== 'Lunch' && category !== 'Dinner');
  const isGenericRestaurantResult = isGenericRestaurantType && !conflictingCuisineType;
  const isBarOrRestaurantResult = isGenericRestaurantResult
    || primaryType === 'bar'
    || placeTypes.has('bar');
  const primaryIsHospitality = FOOD_SERVICE_TYPES.has(primaryType)
    || PUB_TYPES.has(primaryType)
    || STAY_TYPES.has(primaryType)
    || (!INTEREST_TYPES.has(primaryType) && !SHOP_TYPES.has(primaryType)
      && /(?:^|[\s_])(?:restaurant|cafe|coffee|bar|pub|inn|tavern|hotel|motel|hostel|lodging|guest|night club|food court|takeaway)(?:$|[\s_])/.test(typeText));
  const primaryIsInterest = INTEREST_TYPES.has(primaryType);
  const primaryIsShop = SHOP_TYPES.has(primaryType) || primaryType === 'bakery' || hasShopTextSignal;
  const isShop = hasAny(placeTypes, SHOP_TYPES)
    || (placeTypes.has('bakery') && !hasFoodServiceType)
    || hasShopTextSignal;

  const categories = new Set<DiscoveryCategory>();
  // Hospitality wins when Google supplies both a service type and a broad
  // retail/landmark type. A restaurant inside a station or shopping centre
  // is still a restaurant; the parent place is not its category.
  if (!primaryIsHospitality && primaryIsInterest) {
    return { primary: 'Place of Interest', categories: ['Places of Interest'] };
  }
  if (!primaryIsHospitality && primaryIsShop) {
    return { primary: 'Shop', categories: [isFashionRetail ? 'Retail' : 'Shops'] };
  }
  if (isStay) return { primary: 'Stay', categories: ['Stays'] };
  if (!hasFoodServiceType && !hasAny(placeTypes, PUB_TYPES) && !knownPubWithRooms && !isStay) {
    if (hasAny(placeTypes, INTEREST_TYPES)) {
      return { primary: 'Place of Interest', categories: ['Places of Interest'] };
    }
    if (isShop) {
      return { primary: 'Shop', categories: [isFashionRetail ? 'Retail' : 'Shops'] };
    }
  }

  for (const [category, matchingTypes] of CUISINE_TYPES) {
    if (
      matchingTypes.some((type) => placeTypes.has(type))
      || (isGenericRestaurantResult && CUISINE_QUERY_SIGNALS[category]?.test(sourceText))
    ) {
      categories.add(category);
    }
  }

  if (
    placeTypes.has('steak_house')
    || /\b(?:steak|grill|barbecue|bbq|churrasco|roast)\b/.test(normalized)
    || (isGenericRestaurantResult && /\b(?:steakhouses?|barbecue|bbq|churrasco)\b/.test(sourceText))
  ) {
    categories.add('Meat');
  }
  if (
    placeTypes.has('chicken_restaurant')
    || /\b(?:fried|grilled|roast)?\s*chicken\b/.test(normalized)
    || (hasFoodServiceType && /\bchicken\b/.test(sourceText))
  ) {
    categories.add('Chicken');
  }
  if (
    placeTypes.has('pizza_restaurant')
    || /\bpizza\b/.test(normalized)
    || (isGenericRestaurantResult && /\bpizza\b/.test(sourceText))
  ) {
    categories.add('Pizza');
  }
  if (
    placeTypes.has('hamburger_restaurant')
    || /\bburgers?\b/.test(normalized)
    || (isGenericRestaurantResult && /\bburgers?\b/.test(sourceText))
  ) {
    categories.add('Burgers');
  }

  const isCoffee = placeTypes.has('cafe') || placeTypes.has('coffee_shop')
    || /\b(?:cafe|coffee)\b/.test(input.type.toLowerCase())
    || (isGenericRestaurantResult && /\bcoffee\b/.test(sourceText));
  const pubSignal = /\b(?:pubs?|public houses?|gastropubs?|beer gardens?|alehouses?|taprooms?|brewpubs?|brewery pubs?|sports pubs?|irish pubs?|traditional pubs?|inns?|taverns?|pubs?\s+with\s+rooms?)\b/;
  const isPub = knownPubWithRooms
    || hasAny(placeTypes, PUB_TYPES)
    || /\b(?:pub|gastropub|beer garden|taproom|brewery|alehouse|inn|tavern)\b/.test(input.type.toLowerCase())
    || ((hasFoodServiceType || placeTypes.has('lodging') || placeTypes.has('bed_and_breakfast') || placeTypes.has('hotel')) && pubSignal.test(normalized))
    || (isBarOrRestaurantResult && pubSignal.test(sourceText));
  const isBar = placeTypes.has('bar') || placeTypes.has('wine_bar') || placeTypes.has('bar_and_grill')
    || /\b(?:bar|cocktail)\b/.test(input.type.toLowerCase())
    || (isBarOrRestaurantResult && /\b(?:cocktail|wine bars?)\b/.test(sourceText));
  const isNightlife =
    hasAny(placeTypes, NIGHTLIFE_TYPES)
    || placeTypes.has('event_venue')
    || placeTypes.has('performing_arts_theater');
  const isRestaurant = hasFoodServiceType && !isCoffee && !isPub && !isBar && !isNightlife && !isStay;

  if (isCoffee) categories.add('Coffee');
  if (isPub) categories.add('Pubs');
  if (isStay) categories.add('Stays');
  if (isBar) categories.add('Bar');
  if (isBar || isPub) categories.add('Drinks');
  if (
    isNightlife
    || (hasFoodServiceType && /\b(?:nightlife|clubs?|live music|sports bars?|entertainment)\b/.test(sourceText))
  ) {
    categories.add('Nightlife');
    categories.add('Drinks');
  }
  if (
    hasAny(placeTypes, SPORTS_TYPES)
    || /\b(?:sports|football|rugby) (?:bar|pub)\b|\bpubs? showing (?:live )?(?:sports|football|rugby|cricket)\b/.test(normalized)
    || ((isBarOrRestaurantResult || isPub) && /\b(?:sports|football|cricket|darts|bowling|rugby)\b/.test(sourceText))
  ) {
    categories.add('Sports');
  }
  if (
    placeTypes.has('breakfast_restaurant')
    || ((hasFoodServiceType || isCoffee) && /\b(?:breakfast|morning food)\b/.test(sourceText))
  ) {
    categories.add('Breakfast');
  }
  if (placeTypes.has('brunch_restaurant') || (hasFoodServiceType && /\bbrunch\b/.test(sourceText))) categories.add('Brunch');
  if (
    hasFoodServiceType
    && (/\bbottomless\b/.test(normalized) || /\bbottomless\b/.test(sourceText))
  ) {
    categories.add('Bottomless');
  }
  if (
    (hasFoodServiceType || isBar || isPub || isNightlife)
    && (
      /\b(?:happy\s*hour|2[\s-]*for[\s-]*1|two[\s-]*for[\s-]*one|cocktail\s*deals?|drinks?\s*deals?|bottomless|set\s*menu|simmons|be at one|dirty martini|tequila mockingbird|tonight josephine|blame gloria|barrio|slug\s*(?:&|and)\s*lettuce|all bar one|las iguanas|turtle bay|revoluci[oó]n de cuba|revolution|the cocktail club|london cocktail club|bar salsa|adventure bar|pitcher\s*(?:&|and)\s*piano)\b/.test(normalized)
      || /\b(?:happy\s*hour|2[\s-]*for[\s-]*1|drinks?\s*deals?|drinks?\s*offers?|cocktail\s*deals?|set\s*menu\s*deals?)\b/.test(sourceText)
    )
  ) {
    categories.add('Happy Hour & Deals');
  }
  if (isRestaurant || isCoffee || isPub) categories.add('Lunch');
  if (isRestaurant || isPub || isBar) categories.add('Dinner');

  if (!categories.size && hasFoodServiceType) {
    categories.add('Lunch');
    categories.add('Dinner');
  }

  const primary = isCoffee ? 'Coffee' : isPub ? 'Pub' : isStay ? 'Stay' : isBar || isNightlife ? 'Bar' : 'Restaurant';
  return { primary, categories: [...categories] };
}

export type IsolatedDiscoveryCategory = 'Shops' | 'Retail' | 'Stays';
type DiscoveryIsolationInput = {
  id?: string;
  name?: string;
  type?: string;
  category?: string;
  discoveryCategories?: readonly string[];
};

export function isolatedDiscoveryCategory(venue: DiscoveryIsolationInput): IsolatedDiscoveryCategory | null {
  const labels = new Set(venue.discoveryCategories ?? []);
  if (venue.category === 'Stay' || labels.has('Stays')) return 'Stays';

  const classification = classifyGooglePlace({
    id: venue.id,
    name: venue.name ?? '',
    type: venue.type ?? '',
    primaryType: venue.type ?? '',
  });
  if (classification.primary === 'Stay' || classification.categories.includes('Stays')) return 'Stays';
  if (labels.has('Retail') || classification.categories.includes('Retail')) return 'Retail';
  if (labels.has('Shops') || venue.category === 'Shop' || classification.primary === 'Shop') return 'Shops';
  return null;
}

export function isIsolatedDiscoveryVenue(venue: DiscoveryIsolationInput): boolean {
  return isolatedDiscoveryCategory(venue) !== null;
}

export function matchesDiscoveryCategoryIsolation(
  venue: DiscoveryIsolationInput,
  category: string,
): boolean {
  const isolatedCategory = isolatedDiscoveryCategory(venue);
  if (isolatedCategory) return isolatedCategory === category;
  return !['Shops', 'Retail', 'Stays'].includes(category);
}