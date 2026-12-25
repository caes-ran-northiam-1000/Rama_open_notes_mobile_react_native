/**
 * Built-in note templates for common use cases.
 */

export interface NoteTemplate {
  id: string;
  name: string;
  icon: string;
  category: string;
  title: string;
  body: string;
  description?: string;
}

export const BUILTIN_TEMPLATES: NoteTemplate[] = [
  {
    id: "blank",
    name: "Blank",
    icon: "document-outline",
    category: "Basic",
    title: "",
    body: "",
    description: "Start with a blank note",
  },
  {
    id: "meeting",
    name: "Meeting Notes",
    icon: "people-outline",
    category: "Work",
    title: "Meeting — ",
    body: `## Attendees
- 
- 

## Agenda
- 
- 

## Notes
- 
- 

## Action Items
- [ ] 
- [ ] 

## Next Steps
- `,
    description: "Capture meeting discussions and action items",
  },
  {
    id: "daily-journal",
    name: "Daily Journal",
    icon: "journal-outline",
    category: "Personal",
    title: "Journal — ",
    body: `## Today's Date
{{date}}

## Mood
😊 😐 😔

## Highlights
- 
- 

## Challenges
- 
- 

## Tomorrow's Goals
- [ ] 
- [ ] 

## Gratitude
- `,
    description: "Daily reflection and planning",
  },
  {
    id: "weekly-review",
    name: "Weekly Review",
    icon: "calendar-outline",
    category: "Productivity",
    title: "Weekly Review — ",
    body: `## Week of
{{date}}

## Accomplishments
- 
- 

## What Went Well
- 
- 

## What Could Be Improved
- 
- 

## Focus for Next Week
- 
- `,
    description: "Review and plan your week",
  },
  {
    id: "project-planning",
    name: "Project Planning",
    icon: "albums-outline",
    category: "Work",
    title: "Project — ",
    body: `## Project Overview
**Goal:** 
**Timeline:** 
**Stakeholders:** 

## Milestones
- [ ] Milestone 1
- [ ] Milestone 2
- [ ] Milestone 3

## Resources Needed
- 
- 

## Risks & Mitigation
| Risk | Impact | Mitigation |
|------|--------|-----------|
|      |        |           |

## Notes
- `,
    description: "Plan and track project progress",
  },
  {
    id: "book-summary",
    name: "Book Summary",
    icon: "book-outline",
    category: "Learning",
    title: "Book: ",
    body: `## Book Information
**Author:** 
**Genre:** 
**Pages:** 
**Date Read:** 

## Summary
- 
- 

## Key Takeaways
- 
- 

## Favorite Quotes
> 

## Rating
⭐⭐⭐⭐⭐`,
    description: "Summarize books you've read",
  },
  {
    id: "brainstorm",
    name: "Brainstorm",
    icon: "bulb-outline",
    category: "Creative",
    title: "Brainstorm — ",
    body: `## Topic/Problem
What are we solving?

## Ideas
1. 
2. 
3. 
4. 
5. 

## Pros & Cons
| Idea | Pros | Cons |
|------|------|------|
|      |      |      |

## Next Steps
- `,
    description: "Capture and organize ideas",
  },
  {
    id: "habit-tracker",
    name: "Habit Tracker",
    icon: "fitness-outline",
    category: "Personal",
    title: "Habit Tracker — ",
    body: `## Daily Habits
| Habit | Mon | Tue | Wed | Thu | Fri | Sat | Sun |
|-------|-----|-----|-----|-----|-----|-----|-----|
|       |     |     |     |     |     |     |     |
|       |     |     |     |     |     |     |     |
|       |     |     |     |     |     |     |     |

## Weekly Reflection
- `,
    description: "Track daily habits",
  },
  {
    id: "sprint-retrospective",
    name: "Sprint Retrospective",
    icon: "refresh-outline",
    category: "Work",
    title: "Sprint Retrospective — ",
    body: `## Sprint #
**Dates:** 
**Team:** 

## What Went Well
- 
- 

## What Didn't Go Well
- 
- 

## Action Items for Next Sprint
- [ ] 
- [ ] 

## Team Feedback
- `,
    description: "Agile sprint retrospective",
  },
  {
    id: "meal-planner",
    name: "Meal Planner",
    icon: "restaurant-outline",
    category: "Personal",
    title: "Meal Planner — ",
    body: `## Weekly Meals

### Monday
- Breakfast: 
- Lunch: 
- Dinner: 

### Tuesday
- Breakfast: 
- Lunch: 
- Dinner: 

### Wednesday
- Breakfast: 
- Lunch: 
- Dinner: 

### Thursday
- Breakfast: 
- Lunch: 
- Dinner: 

### Friday
- Breakfast: 
- Lunch: 
- Dinner: 

### Shopping List
- `,
    description: "Plan your weekly meals",
  },
  {
    id: "travel-planner",
    name: "Travel Planner",
    icon: "airplane-outline",
    category: "Personal",
    title: "Trip — ",
    body: `## Trip Details
**Destination:** 
**Dates:** 
**Travelers:** 

## Itinerary
| Day | Morning | Afternoon | Evening |
|-----|---------|-----------|---------|
|     |         |           |         |

## Packing List
- [ ] 
- [ ] 

## Important Info
- Flight/Transport: 
- Accommodation: 
- Emergency Contacts: `,
    description: "Plan your travel itinerary",
  },
  {
    id: "learning-log",
    name: "Learning Log",
    icon: "school-outline",
    category: "Learning",
    title: "Learning — ",
    body: `## Topic
What did I learn?

## Key Concepts
- 
- 

## Resources
- 
- 

## Practice Exercises
- [ ] 
- [ ] 

## Next Steps
- `,
    description: "Track your learning progress",
  },
  {
    id: "voice-memo",
    name: "Voice Memo",
    icon: "mic-outline",
    category: "Media",
    title: "Voice memo — ",
    body: "",
    description: "Start a recording and attach it to a note",
  },
  {
    id: "decision-matrix",
    name: "Decision Matrix",
    icon: "grid-outline",
    category: "Productivity",
    title: "Decision — ",
    body: `## Decision to Make
What are we deciding?

## Options
1. 
2. 
3. 

## Criteria
| Criteria | Weight | Option 1 | Option 2 | Option 3 |
|----------|--------|----------|----------|----------|
|          |        |          |          |          |

## Conclusion
Selected option: 
Reason: `,
    description: "Make data-driven decisions",
  },
];

/**
 * Get templates by category.
 */
export function getTemplatesByCategory(category: string): NoteTemplate[] {
  return BUILTIN_TEMPLATES.filter((t) => t.category === category);
}

/**
 * Get all template categories.
 */
export function getTemplateCategories(): string[] {
  return [...new Set(BUILTIN_TEMPLATES.map((t) => t.category))];
}

/**
 * Get a template by ID.
 */
export function getTemplateById(id: string): NoteTemplate | undefined {
  return BUILTIN_TEMPLATES.find((t) => t.id === id);
}

/**
 * Search templates by name or description.
 */
export function searchTemplates(query: string): NoteTemplate[] {
  const q = query.toLowerCase();
  return BUILTIN_TEMPLATES.filter(
    (t) =>
      t.name.toLowerCase().includes(q) ||
      t.description?.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q)
  );
}


export interface CustomNoteTemplate {
  name: string;
  body: string;
}

export const MAX_CUSTOM_TEMPLATES = 50;
export const MAX_TEMPLATE_NAME_LENGTH = 60;
export const MAX_TEMPLATE_BODY_LENGTH = 30_000;

/** Validate custom templates before they enter durable preferences. */
export function normalizeCustomTemplates(value: unknown): CustomNoteTemplate[] {
  if (!Array.isArray(value)) return [];
  const output: CustomNoteTemplate[] = [];
  const names = new Set<string>();
  for (const item of value.slice(0, MAX_CUSTOM_TEMPLATES * 2)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.name !== "string" || typeof raw.body !== "string") continue;
    const name = raw.name.trim();
    if (!name || name.length > MAX_TEMPLATE_NAME_LENGTH || raw.body.length > MAX_TEMPLATE_BODY_LENGTH) continue;
    const key = name.toLocaleLowerCase();
    if (names.has(key)) continue;
    names.add(key);
    output.push({ name, body: raw.body });
    if (output.length >= MAX_CUSTOM_TEMPLATES) break;
  }
  return output;
}

export function searchTemplateList<T extends NoteTemplate>(
  templates: readonly T[],
  query: string,
  category = "All",
): T[] {
  const q = query.trim().toLocaleLowerCase();
  return templates.filter((template) => {
    if (category !== "All" && template.category !== category) return false;
    if (!q) return true;
    return template.name.toLocaleLowerCase().includes(q) ||
      template.category.toLocaleLowerCase().includes(q) ||
      (template.description ?? "").toLocaleLowerCase().includes(q) ||
      template.body.toLocaleLowerCase().includes(q);
  });
}

export function getAllTemplateCategories(customTemplates: readonly CustomNoteTemplate[] = []): string[] {
  return ["All", ...getTemplateCategories(), ...(customTemplates.length ? ["Custom"] : [])];
}
