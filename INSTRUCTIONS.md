# Lead Desk - Assignment Brief

## Objective

Take over an existing app, find out why it misbehaves, fix it, and explain what you found.

## Brief

You will take over Lead Desk, a small app that collects enquiries from websites, lists them for a sales team and sends a daily summary.

Its users have reported six problems. Your job is to fix them.

**Get the code:** [github.com/devmojito/lead-desk](https://github.com/devmojito/lead-desk)

You can use any AI tools you like.

## The Assignment: Fix Lead Desk

**Stack:** React frontend, Node.js (Express) API, SQLite database. It runs on your machine with no accounts or paid services.

### Reported Problems

1. "Leads that come in late at night are missing from the next morning's summary."
2. "The Leads today counter sometimes drops back to zero on the live site. It works fine on the developer's laptop."
3. "The leads list takes several seconds to load now that we have a few hundred leads."
4. "A sales manager says she can see leads that belong to the Accounts team."
5. "After the latest database migration, the notes on every lead show up empty."
6. "Some people get our thank-you message twice, and their lead shows up twice in the list."

### For Each Problem

- Find the cause and fix it.
- Add a test that fails before your fix and passes after it.
- Write it up in `INCIDENTS.md`: how you found it, what caused it and how you fixed it.

## Follow the Instructions

### Focus Areas

- Did you find the real cause of each problem?
- Does a test back up each fix?
- Are your changes small and easy to read?
- Does `INCIDENTS.md` explain your thinking clearly?

### Submission Guidelines

#### 1. Repository

- A public GitHub repository with your fixes and tests, forked or cloned from github.com/devmojito/lead-desk.

#### 2. Files in the Repository

- `INCIDENTS.md`
- `TRANSCRIPT.md` with your AI chat transcripts, unedited. Share links are fine.

#### 3. Commits

- Commit at least every 30 minutes and keep your full history.

#### 4. Tests

- All tests pass with the commands in the README.

## Instructions

1. Fix the app as it is. Do not rewrite it.
2. Do the work yourself.
3. Use clean, secure coding practices.

**NOTE:** Setup steps and production notes are in the README.