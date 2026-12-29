import React from 'react';
import {Tile} from '../ui/Art.jsx';

/** One way days get here: what it is, how it stands, and the one thing to do about it. What that opens is a card of its own. */
export default function Way({icon,name,status,alert,action,children}){
  return <><section className="set-card fit-way"><Tile kind={icon}/><div><h2>{name}</h2><p role={alert?'alert':undefined}>{status}</p></div>{action}</section>
    {children&&<section className="set-card fit-panel">{children}</section>}</>;
}
