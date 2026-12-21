import {COURSE_VERSION,starterDesign} from './model';
import {runSimulation} from './physics';

export function runGripPair(){
 const vehicle=starterDesign('scout');
 const conditions=[{name:'Lower grip',value:0.15},{name:'Standard grip',value:3.5}] as const;
 return conditions.map(({name,value})=>{
  const result=runSimulation(vehicle,{labWheelGrip:value,courseVersion:COURSE_VERSION,maxSeconds:10,record:false});
  const {success,distance,checkpoints,time,reason}=result;
  return {name,value,success,distance,checkpoints,time,reason};
 });
}
