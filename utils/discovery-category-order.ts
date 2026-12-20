const PRIORITIES = {
  morning: ['Breakfast', 'Coffee', 'Stays', 'Brunch'],
  brunch: ['Brunch', 'Coffee', 'Stays', 'Bottomless', 'Lunch'],
  lunch: ['Lunch', 'Stays', 'Brunch', 'Bottomless', 'Coffee'],
  afternoon: ['Dinner', 'Stays', 'Drinks', 'Bar', 'Pubs'],
  evening: ['Dinner', 'Stays', 'Bar', 'Pubs', 'Drinks', 'Live Music'],
  late: ['Nightlife', 'Stays', 'Bar', 'Pubs', 'Live Music'],
};

export function discoveryDayPart(date = new Date()): keyof typeof PRIORITIES {
  const hour = date.getHours();
  return hour >= 5 && hour < 11 ? 'morning' : hour >= 11 && hour < 12 ? 'brunch'
    : hour >= 12 && hour < 16 ? 'lunch' : hour >= 16 && hour < 18 ? 'afternoon'
      : hour >= 18 && hour < 22 ? 'evening' : 'late';
}

export function orderDiscoveryCategories<T extends { label: string }>(
  categories: T[],
  part: keyof typeof PRIORITIES,
) {
  const priority: readonly string[] = ['All', ...PRIORITIES[part]];
  const rank = (item: T) => {
    const index = priority.indexOf(item.label);
    return index < 0 ? 100 : index;
  };
  const ordered = categories.map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
    .map(entry => entry.item);

  const stays = ordered.find(item => item.label === 'Stays');
  const withoutStays = ordered.filter(item => item.label !== 'Stays');
  const retailIndex = withoutStays.findIndex(item => item.label === 'Retail');
  if (!stays || retailIndex < 0) return ordered;

  return [
    ...withoutStays.slice(0, retailIndex + 1),
    stays,
    ...withoutStays.slice(retailIndex + 1),
  ];
}
