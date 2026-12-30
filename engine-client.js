'use strict';
if (!window.labCall && window.cortesSecure?.sessionToken) window.labCall = async (action,args = []) => {
  const response = await fetch('/api/lab',{method:'POST',headers:{'Content-Type':'application/json',
    'X-Cortes-Token':await window.cortesSecure.sessionToken()},body:JSON.stringify({action,args})});
  const payload = await response.json();
  if (!response.ok) throw Error(payload.error);
  return payload.value;
};
