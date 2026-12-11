# OKR (Goals & Progress)

A shared tracker for the whole instance: objectives with measurable key results, the people who own them, periodic check-ins with a traffic light, and a three-year roadmap.

## Language

**Person**:
A member of the OKR team who can own Key Results. Not a login and not a retro Session; just a name and an optional role.
_Avoid_: User, member, owner (as a noun for the record), retro Team

**Team page**:
The page listing all People and their progress. It keeps the name "Team" even though a retro Team is a different concept.
_Avoid_: People page

**Objective**:
A qualitative goal with an optional Code and Area, made up of at least one Key Result.
_Avoid_: OKR, goal

**Code**:
A short optional label for an Objective, such as "O7".
_Avoid_: Number, no

**Area**:
An optional free-text grouping label on an Objective, such as "market research".
_Avoid_: Category

**Key Result**:
A measurable outcome of an Objective with a start value, a target, a current value, a unit, an owner and a Due quarter.
_Avoid_: KR (in UI text), metric

**Due quarter**:
The calendar quarter (`YYYY-Qn`) by which a Key Result should reach its target.
_Avoid_: Deadline, due date

**Interim target**:
A value a Key Result should have reached by the end of a given quarter, on the way to its target.
_Avoid_: Milestone, intermediate

**Progress**:
How far a Key Result's current value has moved from start to target, as a share between 0% and 100%. An Objective's progress is the average of its Key Results' progress.
_Avoid_: Completion

**Check-in**:
A timestamped update on one Objective: new current values for its Key Results, the Traffic light, an optional comment, and its author.
_Avoid_: Update, review

**Traffic light**:
The Objective's manually chosen status from its latest Check-in: On track (green), At risk (yellow) or Critical (red). Never derived from Progress.
_Avoid_: Ampel, health, status

**Author**:
The display name of the retro Session that made a Check-in, captured when the Check-in was made.
_Avoid_: User, owner

## Planning

**Plan start**:
The first quarter of the plan. Year 1 is the four quarters from there; years 2 and 3 follow.
_Avoid_: Start year

**Period**:
A filter over Due quarters: the entire plan, one plan year, or a single quarter.
_Avoid_: Timespan, timeframe

**Roadmap column**:
One of the seven slots of the roadmap: the four quarters of year 1, the two halves of year 2, and year 3 as a whole.
_Avoid_: Period, timespan

## Relationships

- An Objective has one or more Key Results; each Key Result has at most one Person as owner.
- A Check-in belongs to exactly one Objective.
- Deleting a Person leaves their Key Results without an owner.
