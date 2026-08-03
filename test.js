fetch("https://www.google.com")
  .then(r => console.log("Status:", r.status))
  .catch(console.error);