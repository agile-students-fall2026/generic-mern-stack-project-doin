export const interestCatalog = Object.freeze([
  "Coffee",
  "Running",
  "Art",
  "Movies",
  "Food",
  "Music",
  "Study",
  "Games",
  "Sports",
  "Hiking",
]);

const interestLabels = new Map([
  ["Coffee", "Coffee & Conversation"],
  ["Music", "Music & Concerts"],
  ["Movies", "Movie Nights"],
  ["Food", "Food & Dining"],
  ["Games", "Gaming"],
  ["Sports", "Playing Sports"],
  ["Art", "Art & Creativity"],
  ["Study", "Study Groups"],
]);

export function getInterestLabel(value) {
  return interestLabels.get(value) ?? value;
}

export function matchInterestLabels(values, query) {
  const term = query.toLowerCase();
  return values.filter((value) =>
    value.toLowerCase().includes(term) || getInterestLabel(value).toLowerCase().includes(term)
  );
}
