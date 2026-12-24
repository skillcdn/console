---
"@skillcdn/console": patch
---

A category's row, an agent account's name, what it does and its day, and the forms of a task and of a goal save what was changed on them, and nothing else.
Before, each sent values its user had not touched, so somebody else's change made while the form was open was taken back without a word; a category that another administrator recoloured even offered to be saved back.
A field nobody touched shows what stands now, as others change it, and one that was saved is nobody's change any more.
The people at work on a task and its links go with what was put on them and taken off them, laid on the task as it is read within the save.

For whoever builds on the package: `TaskForm` and `GoalForm` hand `onSubmit` of a task or a goal that stands what was changed alone, which may be nothing, where they handed all its fields; of a new one all of them, as before.
`TaskForm` hands beside it the way to lay the same on the task read since, and `TaskView` passes both on by `onChange`.
`CategoryList` names in `onChange` the name or the colour that was changed, or both.
