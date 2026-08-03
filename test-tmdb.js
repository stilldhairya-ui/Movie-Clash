const axios = require("axios");

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJkYWU4YjJmMjhhMWJlNWU1OGI0YWM3NGQyMjU5OGJmMyIsIm5iZiI6MTc4NDk2OTUzNS40MDUsInN1YiI6IjZhNjQ3OTNmMGUyZDI2MzQ1Y2MzMDI1OCIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.79q1opUcDC5XEQWWyQXHO8A_SX8zWmrZTApiCt0p1vA";

async function test() {
  try {
    console.log("Testing TMDb...");

    const res = await axios.get(
      "https://api.themoviedb.org/3/search/person",
      {
        params: {
          query: "Shah Rukh Khan",
          page: 1,
          include_adult: false,
        },
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          Accept: "application/json",
        },
        timeout: 15000,
      }
    );

    console.log("SUCCESS");
    console.log(res.data.results[0]);
  } catch (e) {
    console.log("FAILED");
    console.log("Code:", e.code);
    console.log("Message:", e.message);

    if (e.response) {
      console.log("Status:", e.response.status);
      console.log(e.response.data);
    }
  }
}

test();