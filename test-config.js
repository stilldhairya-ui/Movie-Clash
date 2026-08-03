const axios = require("axios");

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJkYWU4YjJmMjhhMWJlNWU1OGI0YWM3NGQyMjU5OGJmMyIsIm5iZiI6MTc4NDk2OTUzNS40MDUsInN1YiI6IjZhNjQ3OTNmMGUyZDI2MzQ1Y2MzMDI1OCIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.79q1opUcDC5XEQWWyQXHO8A_SX8zWmrZTApiCt0p1vA";

axios.get("https://api.themoviedb.org/3/configuration", {
  headers: {
    Authorization: `Bearer ${TOKEN}`,
    Accept: "application/json",
  },
  timeout: 15000,
})
.then(res => {
  console.log("SUCCESS");
  console.log(res.status);
})
.catch(err => {
  console.log("FAILED");
  console.log(err.code);
  console.log(err.message);
});