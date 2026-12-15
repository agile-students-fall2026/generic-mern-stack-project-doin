import { useRef } from "react";
import { Link } from "react-router";
import { getInterestLabel } from "../../back-end/src/shared/interestCatalog.js";
import "./DiscoverPeople.css";
import { getPeople } from "./api";
import useApiData from "./useApiData";
import BrowseFilters, { FilterChoice } from "./Components/BrowseFilters";
import PersonCard from "./Components/PersonCard";
import CatalogStatus from "./Components/CatalogStatus";
import Icon from "./Components/Icon";
import { useInterestCatalog } from "./useCatalog";
import { useViewState } from "./viewHistory";

function loadPeople(query, signal) {
  const [search, interest] = JSON.parse(query);
  return getPeople(search, interest, signal);
}

const initialFilters = { search: "", selected: [], open: false };

export default function DiscoverPeople({ refreshKey, userId, relationships,currentUserInterests = [] }) {
  const [{ search, selected, open }, update] = useViewState(initialFilters);
  const summary = useRef(null);
  const searchInput = useRef(null);
  const hasQuery = Boolean(search.trim() || selected.length);
  const catalog = useInterestCatalog();
  const query = JSON.stringify([search.trim(), selected.join(",")]);
  const directory = useApiData(query, loadPeople, refreshKey, 150);
  const { data, error: relationshipError, loading: checkingRelationships, refreshing, retry } = relationships;
  const waiting = directory.loading || checkingRelationships || refreshing;
  const error = relationshipError || directory.error;
  const excluded = new Set([userId, ...(data?.connectedUsers.map((person) => person.id) ?? [])]);
  const people = (directory.data ?? []).filter((person) => !excluded.has(person.id));

  function choose(interest, checked) {
    const next = checked ? [...selected, interest] : selected.filter((value) => value !== interest);
    update({ selected: next });
  }
  function resetSearch() {
  update({
    search: "",
    selected: []
  });

  searchInput.current?.focus();
}

  return (
    <main className="discover doin-page doin-page--app">
      <h1 className="doin-page-title">Discover People</h1>
      <div className="doin-search">
        <Icon name="search" />
        <label className="doin-sr-only" htmlFor="search_input">Search by name, username, or interest</label>
        <input id="search_input" className="doin-input" type="search" ref={searchInput}
          placeholder="Search people or interests" value={search}
          onChange={(event) => update({ search: event.target.value })} />
      </div>
      <BrowseFilters label="Interest filters" open={open} onToggle={(open) => update({ open })}
        active={selected.map((value) => [value, getInterestLabel(value)])} summaryRef={summary}
        removeLabel={(_, label) => `Remove ${label} filter`} onRemove={(interest) => {
          choose(interest, false);
          summary.current?.focus();
        }} onClear={() => {
          update({ selected: [] });
          summary.current?.focus();
        }}>
        {catalog.data && (
          <fieldset>
            <legend>Interests</legend>
            <div className="browse-filter-choices">
              {catalog.data.map((interest) => (
                <FilterChoice key={interest} type="checkbox" name="interest" value={interest}
                  checked={selected.includes(interest)} onChange={(event) => choose(interest, event.target.checked)}>
                  {getInterestLabel(interest)}
                </FilterChoice>
              ))}
            </div>
          </fieldset>
        )}
      
      </BrowseFilters>
      <CatalogStatus catalog={catalog} label="Interests" />

      <section className="browse-results" aria-label="People results">
        {waiting && <p role="status">Loading people...</p>}
        {!waiting && !error && directory.refreshing && (
          <p role="status">Refreshing people...</p>
        )}
        {!waiting && error && (
          <div className="browse-message">
            <p role="alert" className="doin-field-error">
              {relationshipError ? `Could not check your connections. ${relationshipError}` : error}
            </p>
            <button type="button" className="doin-button doin-button--secondary"
              onClick={relationshipError ? retry : directory.invalidate}>
              {relationshipError ? "Retry connections" : "Retry people"}
            </button>
          </div>
        )}

{!waiting && !error && !directory.refreshing &&
  people.length === 0 && (
    <div className="browse-message">
      <p role="status">
        <strong>No people found.</strong>
      </p>

      {hasQuery ? (
        <>
          <p>
            Try another search or reset your interest filters.
          </p>

          <button
            type="button"
            className="doin-button doin-button--secondary"
            onClick={resetSearch}
          >
            Reset people search
          </button>
        </>
      ) : (
        <>
          <p>
            There are no new people to discover right now.
            Visit Connections to manage your existing relationships.
          </p>

          <Link
            to="/connections"
            className="doin-button doin-button--secondary"
          >
            View connections
          </Link>
        </>
      )}
    </div>
)}

        {!waiting && !error && people.map((person) => <PersonCard person={person} key={person.id} currentUserInterests={currentUserInterests} />)}
      </section>
    </main>
  );
}
