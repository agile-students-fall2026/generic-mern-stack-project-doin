
import { useId } from "react";
import { Link } from "react-router";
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

  const otherInterests = interests.filter((interest) =>
    !currentUserInterests.includes(interest)
  );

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
          {sharedInterests.length > 0 ? (
            <>
              <span className="shared-interest-label">
                Shared interests
              </span>

              <span className="shared-interests">
                {sharedInterests.map((interest) => (
                  <span className="shared-interest" key={interest}>
                    {interest}
                  </span>
                ))}
              </span>
            </>
          ) : (
            <span className="no-shared-interests">
              No shared interests
            </span>
          )}

          {otherInterests.length > 0 && (
            <span className="other-interests">
              {otherInterests.join(" · ")}
            </span>
          )}
        </small>
      </span>

      <Icon name="next" />
    </Link>
  );
}
