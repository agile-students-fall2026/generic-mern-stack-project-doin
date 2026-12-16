import { useRef } from "react";
import { Link } from "react-router";
import { getInterestLabel } from "../../back-end/src/shared/interestCatalog.js";
import BrowseFilters from "./Components/BrowseFilters";
import CatalogStatus from "./Components/CatalogStatus";
import PickerSelect from "./Components/PickerSelect";
import DatePicker from "./Components/DatePicker";
import EventCard from "./Components/EventCard";
import EventsTabs from "./Components/EventsTabs";
import Icon from "./Components/Icon";
import "./Explore.css";
import { getEvents, searchEvents } from "./api";
import { formatEventDate, hasEventEnded } from "./eventFormat";
import { isEventDate } from "./eventFormValues";
import useApiData from "./useApiData";
import useEventNow from "./useEventNow";
import { useEventCategoryCatalog } from "./useCatalog";
import { useOrigin, useViewState } from "./viewHistory";

const loadEvents = (_, signal) => getEvents(signal);
const loadFilteredEvents = (query, signal) => searchEvents(JSON.parse(query), signal);
const initialFilters = { search: "", category: "", location: "", date: "", open: false };

export default function Explore({ refreshKey, userId }) {
  const [{ search, category, location, date: dateInput, open }, update] = useViewState(initialFilters);
  const date = isEventDate(dateInput) ? dateInput : "";
  const origin = useOrigin();
  const filterSummary = useRef(null);
  const searchInput = useRef(null);
  const activeFilters = [
    ["category", getInterestLabel(category)],
    ["location", location],
    ["date", formatEventDate(date) || date],
  ].filter(([, value]) => value);
  const hasQuery = Boolean(search.trim() || activeFilters.length);
  const query = hasQuery ? JSON.stringify({ search: search.trim(), category, location, date }) : null;

  const catalog = useEventCategoryCatalog();
  const allEvents = useApiData("events", loadEvents, refreshKey);
  const filteredEvents = useApiData(query, loadFilteredEvents, refreshKey, 250);
  const results = hasQuery ? filteredEvents : allEvents;
  const now = useEventNow();
  const available = (event) => event.organizerId !== userId && !hasEventEnded(event, now);
  const events = (results.data ?? []).filter(available);

  const waiting = results.loading ||
  (results.refreshing && events.length === 0);
  const locations = [...new Set((allEvents.data ?? [])
    .filter(available).map((event) => event.location))].sort();
  if (location && !locations.includes(location)) locations.push(location);

  function clearFilters() {
    update({ category: "", location: "", date: "" });
    filterSummary.current?.focus();
  }
  function clearSearch() {
  update({ search: "" });
  searchInput.current?.focus();
}

  function removeFilter(name) {
    update({ [name]: "" });
    filterSummary.current?.focus();
  }

  return (
    <main className="explore doin-page doin-page--app">
      <header className="doin-title-row">
        <h1 className="doin-page-title">Discover Events</h1>
        <Link className="doin-button doin-button--primary explore-create" to="/create-event" state={origin} aria-label="Create event">
          <Icon name="plus" /> Create
        </Link>
      </header>
      <EventsTabs />
      <div className="doin-search">
        <Icon name="search" />
        <label className="doin-sr-only" htmlFor="event-search">Search events</label>
        <input className="doin-input" id="event-search" type="search" placeholder="Search events, categories, or places"
          ref={searchInput} value={search} onChange={(event) => update({ search: event.target.value })} />
      </div>

      <BrowseFilters className="event-filters" label="Filters" open={open} onToggle={(open) => update({ open })}
        active={activeFilters} summaryRef={filterSummary}
        onClear={clearFilters} onRemove={removeFilter}>
        <div className="event-filter-fields">
          {catalog.data && (
            <div className="event-filter-category">
              <label htmlFor="event-category-filter">Category</label>
              <PickerSelect id="event-category-filter" name="category" options={catalog.data} getOptionLabel={getInterestLabel}
                placeholder="All categories" value={category}
                onChange={(event) => update({ category: event.target.value })} />
            </div>
          )}
          <div>
            <label htmlFor="event-location-filter">Location</label>
            <PickerSelect id="event-location-filter" name="location" options={locations}
              placeholder="All locations" value={location}
              onChange={(event) => update({ location: event.target.value })} />
          </div>
          <div>
            <label htmlFor="event-date-filter">Date</label>
            <DatePicker id="event-date-filter" name="date" value={dateInput}
              onChange={(value) => update({ date: value })} />
          </div>
        </div>
       
      </BrowseFilters>

      {(catalog.loading || catalog.refreshing || catalog.error) && (
        <div className="browse-message">
          <CatalogStatus catalog={catalog} label="Categories" onRetry={() => {
            filterSummary.current?.focus();
            catalog.invalidate();
          }} />
        </div>
      )}

      <section className="browse-results event-results" aria-label="Event results">
       {waiting && (
  <div className="browse-message" role="status">
    <h2>
      {results.loading
        ? hasQuery ? "Searching events…" : "Loading events…"
        : "Refreshing events…"}
    </h2>
  </div>
)}

{!waiting && results.refreshing && (
  <p role="status">Refreshing events…</p>
)}
        {!waiting && results.error && (
          <div className="browse-message browse-message-error event-results-message">
            <h2><Icon name="warning" /> Couldn’t load events</h2>
            <p role="alert" className="doin-field-error">Events could not be loaded. {results.error}</p>
            <button type="button" className="doin-button doin-button--secondary" onClick={() => {
              searchInput.current?.focus();
              results.invalidate();
            }}>
              Retry events
            </button>
          </div>
        )}
        {!waiting && !results.error && (
          events.length > 0
            ? events.map((event) => (
              <EventCard key={event.id} event={event} joined={event.attendeeIds?.includes(userId)} />
            ))
            
: <div
    className="browse-message event-results-message"
    role="status"
  >
    <h2>{hasQuery ? "No events match your search." : "No events yet"}</h2>

    <p>
      {hasQuery
        ? "Try another search or remove your filters."
        : "Be the first to organize an event and bring people together."}
    </p>

    {search.trim() && (
      <button
        type="button"
        className="doin-button doin-button--secondary"
        onClick={clearSearch}
      >
        Clear search
      </button>
    )}

    {activeFilters.length > 0 && (
      <button
        type="button"
        className="doin-button doin-button--secondary"
        onClick={clearFilters}
      >
        Reset event filters
      </button>
    )}

    {!hasQuery && (
      <Link
        to="/create-event"
        state={origin}
        className="doin-button doin-button--primary"
      >
        Create an event
      </Link>
    )}
  </div>

        )}
      </section>
    </main>
  );
}
