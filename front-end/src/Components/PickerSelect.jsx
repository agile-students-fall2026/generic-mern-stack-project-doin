import "./PickerField.css";

export default function PickerSelect({ options, placeholder, getOptionLabel = (option) => option, ...props }) {
  return (
    <select className="doin-input picker-select" {...props}>
      <option value="">{placeholder}</option>
      {options.map((option) => <option key={option} value={option}>{getOptionLabel(option)}</option>)}
    </select>
  );
}
