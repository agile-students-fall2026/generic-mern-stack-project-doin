# Doin — Front-End

The Doin mobile web app front-end: React + Vite, React Router for navigation, Tailwind CSS for styling.

## Prerequisites

- Node.js 22.22.0 or newer
- npm

## Setup

From this directory (front-end/):

    npm ci

## Run locally

    npm run dev

Start the Express API with the private grading environment before opening the URL Vite prints. Follow the [local setup](../README.md#run-locally) for both services.

## Build for production

    npm run build

## Notes

- All components are functional components written in JSX.
- Routing uses React Router 8. The application routes are defined in `src/App.jsx`.
- Styling uses Tailwind CSS 4 through the Vite plugin and Doin’s shared CSS tokens.
