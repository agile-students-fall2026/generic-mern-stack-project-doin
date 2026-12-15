
import { Fragment, useId } from "react";
import { Link } from "react-router";
import { getInterestLabel } from "../../../back-end/src/shared/interestCatalog.js";
import { useOrigin } from "../viewHistory";
import Avatar from "./Avatar";
import Icon from "./Icon";

export default function PersonCard({
  person,
  currentUserInterests = []
}) {
  const origin = useOrigin();
  const interestsId = useId();

  const interests = [...new Set(person.interests ?? [])];

  const sharedInterests = interests.filter((interest) =>
    currentUserInterests.includes(interest)
  );

  const sharedCount = sharedInterests.length;
  const preview = sharedCount ? sharedInterests : interests;
  const visibleInterests = preview.slice(0, 3);
  const remaining = Math.max(0, preview.length - 3);

  return (
    <Link
      className="person-card"
      to={`/discover/${encodeURIComponent(person.id)}`}
      state={origin}
      aria-label={`View ${person.name}'s profile`}
      aria-describedby={interestsId}
    >
      <Avatar src={person.imageUrl} />

      <span className="person-info">
        <h2>{person.name}</h2>

        <small id={interestsId} className="person-interests">
          <span className={sharedCount ? "shared-interest-label" : "no-shared-interests"}>
            {sharedCount ? `${sharedCount} shared ${sharedCount === 1 ? "interest" : "interests"}` : "No shared interests"}
          </span>
          {sharedCount > 0 && (
            <span className="shared-interests">
              {visibleInterests.map((interest, index) => (
                <span className="shared-interest-preview" key={interest}>
                  <span className="shared-interest">{getInterestLabel(interest)}</span>
                  {index === visibleInterests.length - 1 && remaining > 0 && <MoreInterests count={remaining} />}
                </span>
              ))}
            </span>
          )}
          {sharedCount === 0 && preview.length > 0 && (
            <span className="other-interests">
              {visibleInterests.map((interest, index) => (
                <Fragment key={interest}>
                  {index > 0 && " "}
                  <span className="other-interest">
                    {getInterestLabel(interest)}{index < visibleInterests.length - 1 ? " ·" : ""}
                  </span>
                </Fragment>
              ))}
              {remaining > 0 && <> <MoreInterests count={remaining} /></>}
            </span>
          )}
        </small>
      </span>

      <Icon name="next" />
    </Link>
  );
}

function MoreInterests({ count }) {
  return <span className="interest-overflow"><span aria-hidden="true">+{count}</span>
    <span className="doin-sr-only">{count} more {count === 1 ? "interest" : "interests"}</span>
  </span>;
}
