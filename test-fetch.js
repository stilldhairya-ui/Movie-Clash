const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJkYWU4YjJmMjhhMWJlNWU1OGI0YWM3NGQyMjU5OGJmMyIsIm5iZiI6MTc4NDk2OTUzNS40MDUsInN1YiI6IjZhNjQ3OTNmMGUyZDI2MzQ1Y2MzMDI1OCIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.79q1opUcDC5XEQWWyQXHO8A_SX8zWmrZTApiCt0p1vA";

fetch("https://api.themoviedb.org/3/search/person?query=Shah%20Rukh%20Khan", {
  headers: {
    Authorization: `Bearer ${TOKEN}`,
    Accept: "application/json",
  },
})
  .then((r) => r.json())
  .then(console.log)
  .catch(console.error);