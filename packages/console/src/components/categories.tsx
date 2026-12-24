import { type FormEvent, type ReactNode, useState } from "react";
import {
  CATEGORY_COLORS,
  type CategoryColor,
  MAX_CATEGORY_KEY_LENGTH,
  MAX_CATEGORY_NAME_LENGTH,
  type RestCategory,
  type RestCategoryInput,
  type RestCategoryPatch,
} from "../api.js";
import { useWords } from "../i18n/index.js";
import { useChanging } from "./changed.js";
import { isKey, KeyField } from "./key-field.js";
import { keyOf } from "./projects.js";
import { afterRecorded, takenBy } from "./taken.js";
import { Button, CategoryBadge, cx } from "./ui.js";

// The categories tasks are sorted into (ADR-0019), as the workspace's page lists them: each in
// its colour, with the ways for an administrator to rename, recolour, add and remove one. Takes
// its data as props and nothing from the network.

export interface CategoryListProps {
  readonly categories: readonly RestCategory[];
  readonly busy?: boolean | undefined;
  /**
   * Called with a category to add, and answers whether the console took it: the form keeps
   * what was typed where it did not. Left out, the list is read here, not changed.
   */
  readonly onAdd?: ((input: RestCategoryInput) => unknown) | undefined;
  readonly onChange?: ((category: RestCategory, patch: RestCategoryPatch) => void) | undefined;
  readonly onRemove?: ((category: RestCategory) => void) | undefined;
  readonly empty?: ReactNode;
}

/** One category, with its name and its colour open to change where an administrator is looking. */
function CategoryRow(props: {
  readonly category: RestCategory;
  readonly busy: boolean | undefined;
  readonly onChange: ((category: RestCategory, patch: RestCategoryPatch) => void) | undefined;
  readonly onRemove: ((category: RestCategory) => void) | undefined;
}) {
  const words = useWords();
  const { category } = props;
  const stands = { name: category.name, color: category.color };
  const { here, change, laidOn } = useChanging<typeof stands>(stands);
  const { name, color } = here;
  const { name: named, ...recoloured } = laidOn(stands);
  const patch: RestCategoryPatch =
    named === undefined || named.trim() === category.name
      ? recoloured
      : { ...recoloured, name: named.trim() };
  const changed = Object.keys(patch).length > 0;
  if (props.onChange === undefined) {
    return (
      <li className="sc-sheet sc-category-row">
        <CategoryBadge category={category} />
        <code className="sc-project-key">{category.key}</code>
      </li>
    );
  }
  return (
    <li className="sc-sheet sc-category-row">
      <form
        className="sc-category-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (changed && name.trim() !== "") {
            // As it is sent, so that it is no change any more once it stands.
            change({ name: name.trim() });
            props.onChange?.(category, patch);
          }
        }}
      >
        <span className={cx("sc-category-swatch", `sc-category-${color}`)} aria-hidden="true" />
        <label className="sc-field sc-field-inline">
          <span className="sc-visually-hidden">{words.categories.nameOf(category.key)}</span>
          <input
            className="sc-input"
            value={name}
            maxLength={MAX_CATEGORY_NAME_LENGTH}
            required
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
        <code className="sc-project-key">{category.key}</code>
        <label className="sc-field sc-field-inline">
          <span className="sc-visually-hidden">{words.categories.colorOf(category.key)}</span>
          <select
            className="sc-input"
            value={color}
            onChange={(event) => change({ color: event.target.value as CategoryColor })}
          >
            {CATEGORY_COLORS.map((candidate) => (
              <option key={candidate} value={candidate}>
                {words.vocabulary.categoryColor[candidate]}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          disabled={props.busy === true || !changed || name.trim() === ""}
        >
          {words.common.save}
        </Button>
        {props.onRemove !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            disabled={props.busy === true}
            onClick={() => props.onRemove?.(category)}
          >
            {words.common.remove}
          </Button>
        )}
      </form>
    </li>
  );
}

export function CategoryList(props: CategoryListProps) {
  const words = useWords();
  const form = words.categories.form;
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [color, setColor] = useState<CategoryColor>("gray");
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "" || !isKey(key.trim())) {
      return;
    }
    const sent = { key: key.trim(), name: name.trim(), color };
    // What was typed stays until the console took it: a refusal, a key already used say,
    // leaves the name, the key and the colour as they were, to be changed and sent again.
    void takenBy(props.onAdd?.(sent)).then((taken) => {
      setName((current) => afterRecorded(current, sent.name, taken));
      setKey((current) => afterRecorded(current, sent.key, taken));
      if (taken) {
        setKeyTouched(false);
        setColor("gray");
      }
    });
  };
  // The list and the way to add one, each a pane under its title, as the settings' other views
  // have theirs; the list's rows are sheets laid on its pane.
  return (
    <div className="sc-categories">
      {props.categories.length === 0 ? (
        (props.empty ?? null)
      ) : (
        <div className="sc-panel">
          <h2 className="sc-section-title">{words.categories.list}</h2>
          <ul className="sc-category-list" aria-label={words.categories.list}>
            {props.categories.map((category) => (
              <CategoryRow
                key={category.key}
                category={category}
                busy={props.busy}
                onChange={props.onChange}
                onRemove={props.onRemove}
              />
            ))}
          </ul>
        </div>
      )}
      {props.onAdd !== undefined && (
        <div className="sc-panel">
          <h2 className="sc-section-title">{words.categories.add}</h2>
          <form className="sc-form" aria-label={words.categories.addAria} onSubmit={add}>
            <div className="sc-field-row">
              <label className="sc-field">
                <span className="sc-field-label">{form.name}</span>
                <input
                  className="sc-input"
                  value={name}
                  maxLength={MAX_CATEGORY_NAME_LENGTH}
                  required
                  onChange={(event) => {
                    setName(event.target.value);
                    if (!keyTouched) {
                      setKey(keyOf(event.target.value, MAX_CATEGORY_KEY_LENGTH));
                    }
                  }}
                />
              </label>
              <KeyField
                label={form.key}
                hint={form.keyHint}
                value={key}
                most={MAX_CATEGORY_KEY_LENGTH}
                onChange={(value) => {
                  setKeyTouched(true);
                  setKey(value);
                }}
              />
              <label className="sc-field">
                <span className="sc-field-label">{form.color}</span>
                <select
                  className="sc-input"
                  value={color}
                  onChange={(event) => setColor(event.target.value as CategoryColor)}
                >
                  {CATEGORY_COLORS.map((candidate) => (
                    <option key={candidate} value={candidate}>
                      {words.vocabulary.categoryColor[candidate]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="sc-form-actions">
              <Button
                type="submit"
                variant="primary"
                disabled={props.busy === true || name.trim() === "" || !isKey(key.trim())}
              >
                {form.add}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
