import { useId, useLayoutEffect, useRef, useState } from "react";
import Icon from "./Icon";
import "./PickerField.css";

export default function PickerField({
  title, triggerLabel = title, icon, validationMessage = "", onChange, children, ...inputProps
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef(null);
  const dialogId = useId();
  const titleId = useId();

  useLayoutEffect(() => {
    if (!open || dialog.current.open) return;
    dialog.current.showModal();
    dialog.current.querySelector("[data-picker-focus]")?.focus();
  }, [open]);

  return (
    <div className="picker-input">
      <input {...inputProps} type="text" className="doin-input" autoComplete="off" spellCheck={false}
        ref={(input) => { input?.setCustomValidity(validationMessage); }}
        onChange={(event) => onChange(event.target.value)} />
      <button className="picker-trigger" type="button" aria-label={triggerLabel}
        aria-haspopup="dialog" aria-controls={dialogId}
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}>
        <Icon name={icon} />
      </button>
      <dialog className="doin-picker" ref={dialog} id={dialogId} aria-labelledby={titleId}
        onClose={() => setOpen(false)}>
        {open && (
          <>
            <header className="picker-header">
              <h2 id={titleId}>{title}</h2>
              <button type="button" className="picker-icon-button" aria-label="Close picker"
                onClick={() => dialog.current.close()}>×</button>
            </header>
            {children}
          </>
        )}
      </dialog>
    </div>
  );
}
