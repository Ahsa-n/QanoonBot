// Forwards every request to the QanoonBot Worker, so the app is served at qanoonbot.pages.dev
export default {
  fetch(request, env) {
    return env.API.fetch(request);
  },
};
