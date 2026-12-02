import{randomUUID as v}from"node:crypto";import Y from"dotenv";import W from"node:path";Y.config({path:W.resolve(process.cwd(),".env")});var X=["NODE_ENV","PORT","DB_HOST","DB_PORT","DB_NAME","DB_USER","DB_PASSWORD","JWT_SECRET","COOKIE_SECRET","CORS_ALLOWED_ORIGINS","HOST"],h=Object.freeze(["development","production","test"]),O=(e,t)=>{let r=Number(e);if(Number.isNaN(r))throw new Error(`${t} must be a valid number.`);return r},g=(e,t,r)=>e===void 0||e===""?r:O(e,t),Q=e=>{e.forEach(t=>{if(!process.env[t])throw new Error(`Missing required environment variable: ${t}`)})};Q(X);if(!h.includes(process.env.NODE_ENV))throw new Error(`Invalid NODE_ENV: ${process.env.NODE_ENV}. Allowed values: ${h.join(", ")}`);var K=Object.freeze({app:Object.freeze({name:process.env.APP_NAME,version:process.env.APP_VERSION,environment:process.env.NODE_ENV}),cookies:Object.freeze({secret:process.env.COOKIE_SECRET,secure:process.env.COOKIE_SECURE==="true",sameSite:process.env.COOKIE_SAMESITE}),server:Object.freeze({host:process.env.HOST,port:O(process.env.PORT,"PORT"),trustProxy:process.env.TRUST_PROXY==="true"?!0:process.env.TRUST_PROXY==="false"?!1:Number.isInteger(Number(process.env.TRUST_PROXY))?Number(process.env.TRUST_PROXY):process.env.TRUST_PROXY}),database:Object.freeze({host:process.env.DB_HOST,port:O(process.env.DB_PORT,"DB_PORT"),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD,maxConnections:g(process.env.DB_MAX_CONNECTIONS,"DB_MAX_CONNECTIONS",20),idleTimeout:g(process.env.DB_IDLE_TIMEOUT,"DB_IDLE_TIMEOUT",3e4),connectionTimeout:g(process.env.DB_CONNECTION_TIMEOUT,"DB_CONNECTION_TIMEOUT",3e4),dbSlowQueryThreshold:g(process.env.DB_SLOW_QUERY_THRESHOLD,"DB_SLOW_QUERY_THRESHOLD",2e3),connectionRetries:g(process.env.DB_CONNECTION_RETRIES,"DB_CONNECTION_RETRIES",5),connectionRetryDelay:g(process.env.DB_CONNECTION_RETRY_DELAY,"DB_CONNECTION_RETRY_DELAY",1e3)}),jwt:Object.freeze({secret:process.env.JWT_SECRET,expiresIn:process.env.JWT_EXPIRES_IN,refreshExpiresIn:process.env.JWT_REFRESH_EXPIRES_IN}),logging:Object.freeze({level:process.env.LOG_LEVEL,maxSize:process.env.LOG_MAX_SIZE,maxFiles:process.env.LOG_MAX_FILES,zippedArchive:process.env.LOG_ZIPPED_ARCHIVE==="true",logDirectory:process.env.LOG_DIRECTORY}),security:Object.freeze({bcryptSaltRounds:O(process.env.BCRYPT_SALT_ROUNDS,"BCRYPT_SALT_ROUNDS"),rateLimitWindow:O(process.env.RATE_LIMIT_WINDOW,"RATE_LIMIT_WINDOW"),rateLimitMaxRequests:O(process.env.RATE_LIMIT_MAX_REQUESTS,"RATE_LIMIT_MAX_REQUESTS"),rateLimitAuthWindow:O(process.env.RATE_LIMIT_AUTH_WINDOW,"RATE_LIMIT_AUTH_WINDOW"),rateLimitAuthMaxRequests:O(process.env.RATE_LIMIT_AUTH_MAX_REQUESTS,"RATE_LIMIT_AUTH_MAX_REQUESTS")}),compression:Object.freeze({threshold:process.env.COMPRESSION_THRESHOLD??"1kb"}),features:Object.freeze({swagger:process.env.ENABLE_SWAGGER==="true",requestLogging:process.env.ENABLE_REQUEST_LOGGING==="true"}),http:Object.freeze({jsonLimit:process.env.JSON_LIMIT??"1mb",urlEncodedLimit:process.env.URLENCODED_LIMIT??"1mb",corsAllowedOrigins:process.env.CORS_ALLOWED_ORIGINS.split(",").map(e=>e.trim()).filter(Boolean),corsCredentials:process.env.CORS_CREDENTIALS==="true",parameterLimit:O(process.env.PARAMETER_LIMIT,"PARAMETER_LIMIT"),apiPrefix:process.env.API_PREFIX,apiVersion:process.env.API_VERSION}),seeding:Object.freeze({developerUsername:process.env.SEED_DEVELOPER_USERNAME,developerEmail:process.env.SEED_DEVELOPER_EMAIL,developerPassword:process.env.SEED_DEVELOPER_PASSWORD,defaultOrganizationCode:process.env.DEFAULT_ORGANIZATION_CODE,defaultOrganizationName:process.env.DEFAULT_ORGANIZATION_NAME,defaultOrganizationStatus:process.env.DEFAULT_ORGANIZATION_STATUS}),ssl:Object.freeze({enabled:process.env.DB_SSL==="true",rejectUnauthorized:process.env.DB_SSL_REJECT_UNAUTHORIZED==="true",ca:process.env.DB_SSL_CA?.trim()||null})}),p=K;var Z=Object.freeze({app:p.app,server:p.server,database:p.database,jwt:p.jwt,logging:p.logging,http:p.http,cookies:p.cookies,compression:p.compression,security:p.security,features:p.features,seeding:p.seeding,ssl:p.ssl}),o=Z;import{Pool as re}from"pg";import{performance as R}from"node:perf_hooks";import oe from"p-retry";import I from"node:fs";import _ from"node:path";import m from"winston";import b from"winston-daily-rotate-file";var f=_.resolve(o.logging.logDirectory||_.join(process.cwd(),"logs")),J=["combined","error","http","exceptions","rejections"];I.existsSync(f)||I.mkdirSync(f);J.forEach(e=>{let t=_.join(f,e);I.existsSync(t)||I.mkdirSync(t,{recursive:!0})});var L={levels:{error:0,warn:1,info:2,http:3,verbose:4,debug:5},colors:{error:"red",warn:"yellow",info:"green",http:"magenta",verbose:"cyan",debug:"blue"}};m.addColors(L.colors);var D=m.format.combine(m.format.timestamp(),m.format.errors({stack:!0}),m.format.metadata({fillExcept:["message","level","timestamp","label"]}),m.format.json()),ee=m.format.combine(m.format.colorize(),m.format.timestamp({format:"YYYY-MM-DD HH:mm:ss"}),m.format.printf(({timestamp:e,level:t,message:r,stack:a})=>`${e} ${t}: ${a||r}`)),te=[new m.transports.Console({format:ee}),new b({dirname:_.join(f,"combined"),filename:"%DATE%.log",datePattern:"YYYY-MM-DD",maxSize:o.logging.maxSize,maxFiles:o.logging.maxFiles,zippedArchive:o.logging.zippedArchive==="true",level:o.logging.level,format:D}),new b({dirname:_.join(f,"error"),filename:"%DATE%.log",datePattern:"YYYY-MM-DD",level:"error",maxSize:o.logging.maxSize,maxFiles:o.logging.maxFiles,zippedArchive:o.logging.zippedArchive==="true",format:D}),new b({dirname:_.join(f,"http"),filename:"%DATE%.log",datePattern:"YYYY-MM-DD",level:"http",maxSize:o.logging.maxSize,maxFiles:o.logging.maxFiles,zippedArchive:o.logging.zippedArchive==="true",format:D})],N=m.createLogger({levels:L.levels,level:o.logging.level,transports:te,exitOnError:!1,exceptionHandlers:[new b({dirname:_.join(f,"exceptions"),filename:"%DATE%.log",datePattern:"YYYY-MM-DD",format:D})],rejectionHandlers:[new b({dirname:_.join(f,"rejections"),filename:"%DATE%.log",datePattern:"YYYY-MM-DD",format:D})]});N.stream={write(e){N.http(e.trim())}};var s=N;var ae={host:o.database.host,port:o.database.port,database:o.database.database,user:o.database.user,password:o.database.password,max:o.database.maxConnections,idleTimeoutMillis:o.database.idleTimeout,connectionTimeoutMillis:o.database.connectionTimeout,allowExitOnIdle:!1,keepAlive:!0,application_name:o.app.name,slowQueryThreshold:o.database.dbSlowQueryThreshold,ssl:o.ssl.enabled?{rejectUnauthorized:o.ssl.rejectUnauthorized,...o.ssl.ca?{ca:o.ssl.ca}:{}}:!1},l=new re(ae);Object.defineProperty(l,"name",{value:"CRM PostgreSQL Pool",writable:!1});l.on("connect",e=>{s.info("New PostgreSQL client connected.",{processId:e.processID})});l.on("acquire",()=>{s.debug("Database client acquired from pool.")});l.on("remove",()=>{s.debug("Database client removed from pool.")});l.on("error",e=>{s.error("Unexpected PostgreSQL pool error.",{error:e.message,stack:e.stack})});async function se(){let e=R.now();try{return await oe(async()=>{let t=await l.connect();try{let r=await t.query(`
                        SELECT
                            version() AS version,
                            current_database() AS database,
                            current_user AS "user";
                    `),a=R.now()-e;s.info("PostgreSQL connected successfully.",{database:r.rows[0].database,user:r.rows[0].user,version:r.rows[0].version,connectionTime:`${a.toFixed(2)} ms`})}finally{t.release()}},{retries:o.database.connectionRetries,minTimeout:o.database.connectionRetryDelay,factor:1,onFailedAttempt:t=>{s.warn("Unable to connect to PostgreSQL.",{attempt:t.attemptNumber,retriesLeft:t.retriesLeft,message:t.message})}}),!0}catch(t){throw s.error("PostgreSQL startup failed.",{error:t.message,stack:t.stack}),t}}async function ne(e,t=[]){let r=R.now();try{let a=await l.query(e,t),i=R.now()-r;return s.debug("Database query executed.",{duration:`${i.toFixed(2)} ms`,rowCount:a.rowCount}),i>=o.database.slowQueryThreshold&&s.warn("Slow database query detected.",{duration:`${i.toFixed(2)} ms`,threshold:`${o.database.slowQueryThreshold} ms`,rowCount:a.rowCount,query:e,parameters:t}),a}catch(a){throw s.error("Database query failed.",{query:e,parameters:t,error:a.message,stack:a.stack}),a}}async function ie(){try{let e=await l.connect();return s.debug("Transaction client acquired.",{processId:e.processID}),e}catch(e){throw s.error("Failed to acquire transaction client.",{error:e.message,stack:e.stack}),e}}async function ce(){let e=R.now();try{return await l.query("SELECT 1"),{status:"UP",responseTime:`${(R.now()-e).toFixed(2)} ms`,database:o.database.database,pool:{max:l.options.max,total:l.totalCount,idle:l.idleCount,waiting:l.waitingCount},timestamp:new Date().toISOString()}}catch(t){return s.error("Database health check failed.",{error:t.message,stack:t.stack}),{status:"DOWN",error:t.message,timestamp:new Date().toISOString()}}}async function de(){try{s.info("Closing PostgreSQL connection pool..."),await l.end(),s.info("PostgreSQL connection pool closed successfully.")}catch(e){throw s.error("Failed to close PostgreSQL connection pool.",{error:e.message,stack:e.stack}),e}}var le=Object.freeze({pool:l,initialize:se,query:ne,getClient:ie,healthCheck:ce,close:de}),T=le;import{randomUUID as pe}from"node:crypto";var me="TX",y=Object.freeze({READ_COMMITTED:"READ COMMITTED",REPEATABLE_READ:"REPEATABLE READ",SERIALIZABLE:"SERIALIZABLE"}),z=y.READ_COMMITTED,ue=3,Ee=25,Oe=Object.freeze(new Set(["40001","40P01"])),_e=()=>{let e=new Date().toISOString().slice(0,10).replaceAll("-",""),t=pe().split("-")[0].toUpperCase();return`${me}-${e}-${t}`},j=e=>{if(!Object.values(y).includes(e))throw new TypeError(`Unsupported transaction isolation level: ${e}`)},fe=e=>{if(!Number.isInteger(e)||e<0||e>10)throw new TypeError("Transaction maxRetries must be an integer between 0 and 10.")},U=e=>Number(process.hrtime.bigint()-e)/1e6,Te=e=>new Promise(t=>setTimeout(t,e)),Se=e=>{let t=Ee*2**e,r=Math.floor(Math.random()*25);return t+r},Ae=e=>Oe.has(e?.code),P=async(e,{transactionId:t,isolationLevel:r=z}={})=>{if(!e)throw new TypeError("PostgreSQL client is required to begin a transaction.");j(r),await e.query(`BEGIN ISOLATION LEVEL ${r}`),s.debug("Database transaction started.",{transactionId:t,isolationLevel:r})},M=async(e,{transactionId:t}={})=>{if(!e)throw new TypeError("PostgreSQL client is required to commit a transaction.");await e.query("COMMIT"),s.debug("Database transaction committed.",{transactionId:t})},x=async(e,{transactionId:t}={})=>{if(!e)throw new TypeError("PostgreSQL client is required to rollback a transaction.");await e.query("ROLLBACK"),s.warn("Database transaction rolled back.",{transactionId:t})},ge=async(e,t)=>{let r=_e(),a=new Date,i=process.hrtime.bigint(),n=null,E=!1;try{n=await T.getClient(),await P(n,{transactionId:r,isolationLevel:t}),E=!0;let d=Object.freeze({client:n,transactionId:r,startedAt:a,isolationLevel:t}),A=await e(d);await M(n,{transactionId:r}),E=!1;let c=U(i);return s.info("Database transaction completed.",{transactionId:r,isolationLevel:t,durationMs:Number(c.toFixed(2)),status:"committed"}),A}catch(d){if(n&&E)try{await x(n,{transactionId:r}),E=!1}catch(c){s.error("Database transaction rollback failed.",{transactionId:r,originalError:{name:d.name,message:d.message,code:d.code},rollbackError:{name:c.name,message:c.message,code:c.code,stack:c.stack}})}let A=U(i);throw s.error("Database transaction failed.",{transactionId:r,isolationLevel:t,durationMs:Number(A.toFixed(2)),status:"failed",error:{name:d.name,message:d.message,code:d.code,stack:d.stack}}),d}finally{n&&(n.release(),s.debug("Database transaction client released.",{transactionId:r}))}},C=async(e,{isolationLevel:t=z,maxRetries:r=ue}={})=>{if(typeof e!="function")throw new TypeError("Transaction callback must be a function.");j(t),fe(r);let a=0;for(;;)try{return await ge(e,t)}catch(i){if(!Ae(i)||a>=r)throw i;let n=Se(a);s.warn("Retrying transient database transaction failure.",{errorCode:i.code,retryAttempt:a+1,maxRetries:r,delayMs:n,isolationLevel:t}),a+=1,await Te(n)}},ut=Object.freeze({beginTransaction:P,commitTransaction:M,rollbackTransaction:x,executeTransaction:C});var k=(e=null)=>{if(e==null)return T;if(!e.client||typeof e.client.query!="function")throw new TypeError("Invalid transaction context supplied to repository.");return e.client};import H from"bcryptjs";var Re=()=>{let e=o?.security?.bcryptSaltRounds;if(!Number.isInteger(e)||e<10||e>31)throw new Error("Invalid bcrypt salt-round configuration.");return e};async function be(e){if(typeof e!="string")throw new TypeError("Password must be a string.");if(e.length===0)throw new Error("Password cannot be empty.");return H.hash(e,Re())}async function De(e,t){if(typeof e!="string")throw new TypeError("Password must be a string.");if(typeof t!="string")throw new TypeError("Password hash must be a string.");return e.length===0||t.length===0?!1:H.compare(e,t)}var we=Object.freeze({hashPassword:be,verifyPassword:De}),V=we;var Ie=Object.freeze({ACCESS:"access",REFRESH:"refresh"}),Ne=Object.freeze({PENDING:"pending",ACTIVE:"active",INACTIVE:"inactive",SUSPENDED:"suspended",LOCKED:"locked"}),Ce=Object.freeze({MAX_FAILED_ATTEMPTS:5,LOCK_DURATION_MINUTES:15}),ve=Object.freeze({SINGLE_ACTIVE_SESSION:!0,ROTATE_REFRESH_TOKEN:!0}),he=Object.freeze({INVALID_CREDENTIALS:"AUTH_INVALID_CREDENTIALS",ACCOUNT_PENDING:"AUTH_ACCOUNT_PENDING",ACCOUNT_INACTIVE:"AUTH_ACCOUNT_INACTIVE",ACCOUNT_SUSPENDED:"AUTH_ACCOUNT_SUSPENDED",ACCOUNT_LOCKED:"AUTH_ACCOUNT_LOCKED",ACCOUNT_DEACTIVATED:"AUTH_ACCOUNT_DEACTIVATED",INVALID_ACCESS_TOKEN:"AUTH_INVALID_ACCESS_TOKEN",ACCESS_TOKEN_EXPIRED:"AUTH_ACCESS_TOKEN_EXPIRED",INVALID_REFRESH_TOKEN:"AUTH_INVALID_REFRESH_TOKEN",REFRESH_TOKEN_EXPIRED:"AUTH_REFRESH_TOKEN_EXPIRED",SESSION_NOT_FOUND:"AUTH_SESSION_NOT_FOUND",SESSION_REVOKED:"AUTH_SESSION_REVOKED",SESSION_EXPIRED:"AUTH_SESSION_EXPIRED",SESSION_MISMATCH:"AUTH_SESSION_MISMATCH",AUTHENTICATION_REQUIRED:"AUTHENTICATION_REQUIRED",INVALID_AUTHENTICATION_STATE:"AUTH_INVALID_STATE",ACCESS_TOKEN_REQUIRED:"AUTH_ACCESS_TOKEN_REQUIRED"}),Le=Object.freeze({LOGIN_SUCCESS:"AUTH_LOGIN_SUCCESS",REFRESH_SUCCESS:"AUTH_REFRESH_SUCCESS",LOGOUT_SUCCESS:"AUTH_LOGOUT_SUCCESS",SESSION_VALID:"AUTH_SESSION_VALID"}),Ue=Object.freeze({ROOT:"/auth",LOGIN:"/login",REFRESH:"/refresh",LOGOUT:"/logout",ME:"/me"}),ye=Object.freeze({AUTHORIZATION:"authorization",BEARER_PREFIX:"Bearer"}),ze=Object.freeze({USER_AGENT_MAX_LENGTH:1e3,IP_ADDRESS_MAX_LENGTH:45}),je=Object.freeze({JWT:"jwt",PASSWORD:"password"}),Pe=Object.freeze({AUTH_TOKEN_TYPES:Ie,AUTH_ACCOUNT_STATUS:Ne,AUTH_LOGIN_POLICY:Ce,AUTH_SESSION_POLICY:ve,AUTH_ERROR_CODES:he,AUTH_SUCCESS_CODES:Le,AUTH_ROUTES:Ue,AUTH_HEADERS:ye,AUTH_SESSION_METADATA_LIMITS:ze,AUTH_CONFIG_KEYS:je}),F=Pe;var{AUTH_ACCOUNT_STATUS:$}=F,w=Object.freeze([Object.freeze({code:"developer",name:"Developer",description:"Protected highest-authority system role used for system administration, bootstrap and recovery."}),Object.freeze({code:"superadmin",name:"Super Administrator",description:"Protected application administrator role."})]),S=Object.freeze([Object.freeze({code:"user:read",name:"Read Users",description:"View user records.",resource:"user",action:"read"}),Object.freeze({code:"user:navigation",name:"User Management Navigation",description:"Controls visibility of the User Management navigation item.",resource:"user",action:"navigation"}),Object.freeze({code:"user:create",name:"Create Users",description:"Create new users.",resource:"user",action:"create"}),Object.freeze({code:"user:update",name:"Update Users",description:"Update existing users.",resource:"user",action:"update"}),Object.freeze({code:"user:delete",name:"Delete Users",description:"Delete users where permitted by business rules.",resource:"user",action:"delete"}),Object.freeze({code:"role:read",name:"Read Roles",description:"View roles.",resource:"role",action:"read"}),Object.freeze({code:"role:navigation",name:"Role Management Navigation",description:"Controls visibility of the Role Management navigation item.",resource:"role",action:"navigation"}),Object.freeze({code:"role:create",name:"Create Roles",description:"Create normal application roles.",resource:"role",action:"create"}),Object.freeze({code:"role:update",name:"Update Roles",description:"Update normal application roles.",resource:"role",action:"update"}),Object.freeze({code:"role:delete",name:"Delete Roles",description:"Delete normal application roles where permitted.",resource:"role",action:"delete"}),Object.freeze({code:"permission:read",name:"Read Permissions",description:"View permissions.",resource:"permission",action:"read"}),Object.freeze({code:"permission:create",name:"Create Permissions",description:"Create application permissions where permitted.",resource:"permission",action:"create"}),Object.freeze({code:"permission:update",name:"Update Permissions",description:"Update application permissions where permitted.",resource:"permission",action:"update"}),Object.freeze({code:"permission:delete",name:"Delete Permissions",description:"Delete application permissions where permitted.",resource:"permission",action:"delete"}),Object.freeze({code:"organization:read",name:"Read Organizations",description:"View organization records.",resource:"organization",action:"read"}),Object.freeze({code:"organization:create",name:"Create Organizations",description:"Create organizations.",resource:"organization",action:"create"}),Object.freeze({code:"organization:update",name:"Update Organizations",description:"Update organization records.",resource:"organization",action:"update"}),Object.freeze({code:"organization:delete",name:"Delete Organizations",description:"Deactivate organizations where permitted.",resource:"organization",action:"delete"}),Object.freeze({code:"ticket:read",name:"Read Tickets",description:"View tickets.",resource:"ticket",action:"read"}),Object.freeze({code:"ticket:navigation",name:"Ticket Management Navigation",description:"Controls visibility of the Ticket Management navigation item.",resource:"ticket",action:"navigation"}),Object.freeze({code:"ticket:export",name:"Export Tickets",description:"Export tickets accessible to the authenticated user.",resource:"ticket",action:"export"}),Object.freeze({code:"ticket:create",name:"Create Tickets",description:"Create tickets.",resource:"ticket",action:"create"}),Object.freeze({code:"ticket:update",name:"Update Tickets",description:"Update tickets.",resource:"ticket",action:"update"}),Object.freeze({code:"ticket:assign",name:"Assign Tickets",description:"Assign and reassign tickets.",resource:"ticket",action:"assign"}),Object.freeze({code:"ticket:comment",name:"Comment on Tickets",description:"Add comments to tickets.",resource:"ticket",action:"comment"}),Object.freeze({code:"ticket:attachment",name:"Manage Ticket Attachments",description:"Upload, view, download, and delete ticket attachments.",resource:"ticket",action:"attachment"}),Object.freeze({code:"ticket:resolve",name:"Resolve Tickets",description:"Resolve tickets.",resource:"ticket",action:"resolve"}),Object.freeze({code:"ticket:close",name:"Close Tickets",description:"Close tickets.",resource:"ticket",action:"close"}),Object.freeze({code:"option:read",name:"Read Options",description:"View configurable select options.",resource:"option",action:"read"}),Object.freeze({code:"option:navigation",name:"Option Management Navigation",description:"Controls visibility of the Option Management navigation item.",resource:"option",action:"navigation"}),Object.freeze({code:"option:create",name:"Create Options",description:"Create configurable select options.",resource:"option",action:"create"}),Object.freeze({code:"option:update",name:"Update Options",description:"Update configurable select options.",resource:"option",action:"update"}),Object.freeze({code:"option:delete",name:"Delete Options",description:"Deactivate configurable select options.",resource:"option",action:"delete"}),Object.freeze({code:"sla:read",name:"Read SLA",description:"View SLA configuration and information.",resource:"sla",action:"read"}),Object.freeze({code:"sla:create",name:"Create SLA",description:"Create SLA policies.",resource:"sla",action:"create"}),Object.freeze({code:"sla:navigation",name:"SLA Navigation",description:"Controls visibility of the top-level SLA navigation item.",resource:"sla",action:"navigation"}),Object.freeze({code:"sla:update",name:"Update SLA",description:"Update SLA policies.",resource:"sla",action:"update"}),Object.freeze({code:"sla:delete",name:"Delete SLA",description:"Delete SLA policies where permitted.",resource:"sla",action:"delete"}),Object.freeze({code:"sla:activate",name:"Activate SLA",description:"Activate or deactivate SLA policies and calendars.",resource:"sla",action:"activate"}),Object.freeze({code:"sla:calendar_read",name:"Read SLA Calendars",description:"View SLA business calendars and holidays.",resource:"sla",action:"calendar_read"}),Object.freeze({code:"sla:calendar_create",name:"Create SLA Calendar",description:"Create SLA business calendars.",resource:"sla",action:"calendar_create"}),Object.freeze({code:"sla:calendar_update",name:"Update SLA Calendar",description:"Update SLA business calendar settings.",resource:"sla",action:"calendar_update"}),Object.freeze({code:"sla:calendar_delete",name:"Delete SLA Calendar",description:"Delete or safely deactivate SLA calendars.",resource:"sla",action:"calendar_delete"}),Object.freeze({code:"sla:holiday_read",name:"Read SLA Holidays",description:"View SLA calendar holidays.",resource:"sla",action:"holiday_read"}),Object.freeze({code:"sla:holiday_create",name:"Create SLA Holiday",description:"Create SLA calendar holidays.",resource:"sla",action:"holiday_create"}),Object.freeze({code:"sla:holiday_update",name:"Update SLA Holiday",description:"Update SLA calendar holidays.",resource:"sla",action:"holiday_update"}),Object.freeze({code:"sla:holiday_delete",name:"Delete SLA Holiday",description:"Delete SLA calendar holidays.",resource:"sla",action:"holiday_delete"}),Object.freeze({code:"sla:recalculate",name:"Recalculate Ticket SLA",description:"Recalculate a ticket SLA for administrative diagnostics.",resource:"sla",action:"recalculate"}),Object.freeze({code:"dashboard:read",name:"Read Dashboard",description:"Access the dashboard module.",resource:"dashboard",action:"read"}),Object.freeze({code:"dashboard:navigation",name:"Dashboard Navigation",description:"Controls visibility of the Dashboard navigation item.",resource:"dashboard",action:"navigation"}),Object.freeze({code:"dashboard_operational:read",name:"Read Operational Dashboard",description:"View the operational dashboard.",resource:"dashboard_operational",action:"read"}),Object.freeze({code:"dashboard_management:read",name:"Read Management Dashboard",description:"View the management dashboard.",resource:"dashboard_management",action:"read"}),Object.freeze({code:"dashboard_professional:read",name:"Read Professional Dashboard",description:"View the professional dashboard.",resource:"dashboard_professional",action:"read"}),Object.freeze({code:"dashboard_executive:read",name:"Read Executive Dashboard",description:"View the executive dashboard.",resource:"dashboard_executive",action:"read"}),Object.freeze({code:"dashboard_audit:read",name:"Read Audit Dashboard",description:"View the audit dashboard.",resource:"dashboard_audit",action:"read"}),Object.freeze({code:"reports:read",name:"View Reports",description:"View report definitions, generated report history and run details.",resource:"reports",action:"read"}),Object.freeze({code:"reports:navigation",name:"Reports Navigation",description:"Controls visibility of the Reports navigation item.",resource:"reports",action:"navigation"}),Object.freeze({code:"reports:generate",name:"Generate Reports",description:"Generate SLA reports using the configured reporting definitions.",resource:"reports",action:"generate"}),Object.freeze({code:"reports:download",name:"Download Reports",description:"Download finalized report artifacts.",resource:"reports",action:"download"}),Object.freeze({code:"reports:delete",name:"Delete Reports",description:"Permanently delete generated reports and their PDF and Excel files.",resource:"reports",action:"delete"}),Object.freeze({code:"contact:read",name:"Read Contacts",description:"View contacts and their associated ticket counts.",resource:"contact",action:"read"}),Object.freeze({code:"contact:navigation",name:"Contact Management Navigation",description:"Controls visibility of the Contacts navigation item.",resource:"contact",action:"navigation"}),Object.freeze({code:"contact:create",name:"Create Contacts",description:"Create contact records.",resource:"contact",action:"create"}),Object.freeze({code:"contact:update",name:"Update Contacts",description:"Update contact records.",resource:"contact",action:"update"}),Object.freeze({code:"contact:delete",name:"Deactivate Contacts",description:"Deactivate contacts while preserving historical ticket references.",resource:"contact",action:"delete"}),Object.freeze({code:"contact:restore",name:"Reactivate Contacts",description:"Reactivate previously deactivated contacts while preserving historical ticket references.",resource:"contact",action:"restore"})]),B=Object.freeze(S.map(({code:e})=>e)),G=Object.freeze(S.map(({code:e})=>e));function Me(){let e=o.seeding?.developerUsername?.trim(),t=o.seeding?.developerEmail?.trim(),r=o.seeding?.developerPassword,a=o.seeding?.defaultOrganizationCode?.trim(),i=o.seeding?.defaultOrganizationName?.trim(),n=o.seeding?.defaultOrganizationStatus?.trim();if(!e)throw new Error("SEED_DEVELOPER_USERNAME is required.");if(!t)throw new Error("SEED_DEVELOPER_EMAIL is required.");if(!r)throw new Error("SEED_DEVELOPER_PASSWORD is required.");if(r.length<12)throw new Error("SEED_DEVELOPER_PASSWORD must contain at least 12 characters.");if(!a)throw new Error("DEFAULT_ORGANIZATION_CODE is required.");if(!i)throw new Error("DEFAULT_ORGANIZATION_NAME is required.");if(!n)throw new Error("DEFAULT_ORGANIZATION_STATUS is required.");if(!["active","inactive"].includes(n))throw new Error("DEFAULT_ORGANIZATION_STATUS must be either 'active' or 'inactive'.");return Object.freeze({username:e,email:t,password:r,defaultOrganizationCode:a,defaultOrganizationName:i,defaultOrganizationStatus:n})}function xe(){if(o.app.environment!=="development"&&o.app.environment!=="production")throw new Error("RBAC bootstrap seeder can only run in development or production environments.")}function ke(){let e=new Set(w.map(({code:r})=>r));if(e.size!==w.length)throw new Error("Duplicate system role code detected.");if(!e.has("developer")||!e.has("superadmin"))throw new Error("Developer and Super Admin system roles are mandatory.");if(w.length!==2)throw new Error("Bootstrap seeder must contain exactly two system roles.");let t=new Set(S.map(({code:r})=>r));if(t.size!==S.length)throw new Error("Duplicate system permission code detected.");for(let r of S)if(r.code!==`${r.resource}:${r.action}`)throw new Error(`Permission code/resource/action mismatch: ${r.code}`);for(let r of B)if(!t.has(r))throw new Error(`Unknown Super Admin permission: ${r}`);for(let r of G)if(!t.has(r))throw new Error(`Unknown Developer permission: ${r}`)}async function He(e,t){let r=await e.query(`
            SELECT
                id,
                code,
                name,
                description,
                is_system,
                is_immutable,
                is_active
            FROM roles
            WHERE code = $1
            LIMIT 1
        `,[t.code]);if(r.rowCount===0)return(await e.query(`
                INSERT INTO roles (
                    id,
                    code,
                    name,
                    description,
                    is_system,
                    is_immutable,
                    is_active
                )
                VALUES (
                    $1,
                    $2,
                    $3,
                    $4,
                    TRUE,
                    TRUE,
                    TRUE
                )
                RETURNING
                    id,
                    code,
                    name,
                    description,
                    is_system,
                    is_immutable,
                    is_active
            `,[v(),t.code,t.name,t.description])).rows[0];let a=r.rows[0];if(a.is_system!==!0||a.is_immutable!==!0||a.is_active!==!0)throw new Error(`Protected role '${t.code}' exists in an invalid state.`);if(a.name!==t.name)throw new Error(`Protected role '${t.code}' has an invalid name '${a.name}'.`);return a}async function Ve(e,t){return(await e.query(`
            INSERT INTO permissions (
                id,
                code,
                name,
                description,
                resource,
                action,
                is_system,
                is_active
            )
            VALUES (
                $1,
                $2,
                $3,
                $4,
                $5,
                $6,
                TRUE,
                TRUE
            )
            ON CONFLICT (code)
            DO UPDATE SET
                name = EXCLUDED.name,
                description = EXCLUDED.description,
                resource = EXCLUDED.resource,
                action = EXCLUDED.action,
                is_system = TRUE,
                is_active = TRUE,
                updated_at = CURRENT_TIMESTAMP
            RETURNING
                id,
                code,
                name,
                description,
                resource,
                action,
                is_system,
                is_active
        `,[v(),t.code,t.name,t.description,t.resource,t.action])).rows[0]}async function q(e,t,r){await e.query(`
            INSERT INTO role_permissions (
                role_id,
                permission_id
            )
            VALUES ($1, $2)
            ON CONFLICT (
                role_id,
                permission_id
            )
            DO NOTHING
        `,[t,r])}async function Fe(e,t){let r=await e.query(`
            SELECT
                id,
                username,
                email,
                password_hash,
                status,
                failed_login_attempts,
                locked_until,
                email_verified_at,
                password_changed_at,
                deactivated_at
            FROM users
            WHERE
                LOWER(username) = LOWER($1)
                OR LOWER(email) = LOWER($2)
            LIMIT 1
        `,[t.username,t.email]);if(r.rowCount>0){let n=r.rows[0];if(n.username.toLowerCase()!==t.username.toLowerCase()||n.email.toLowerCase()!==t.email.toLowerCase())throw new Error("Developer bootstrap username/email conflicts with an existing user.");if(n.status!==$.ACTIVE)throw new Error("Existing Developer bootstrap user is not active.");return n}let a=await V.hashPassword(t.password);return(await e.query(`
            INSERT INTO users (
                id,
                username,
                email,
                password_hash,
                status,
                failed_login_attempts,
                locked_until,
                email_verified_at,
                password_changed_at
            )
            VALUES (
                $1,
                $2,
                $3,
                $4,
                $5,
                0,
                NULL,
                NOW(),
                NOW()
            )
            RETURNING
                id,
                username,
                email,
                status,
                failed_login_attempts,
                locked_until,
                email_verified_at,
                password_changed_at,
                deactivated_at
        `,[v(),t.username,t.email,a,$.ACTIVE])).rows[0]}async function $e(e,t){return(await e.query(`
      INSERT INTO organizations (
        id,
        code,
        name,
        description,
        status
      )
      VALUES (
        gen_random_uuid(),
        $1,
        $2,
        $3,
        $4
      )
      ON CONFLICT (LOWER(code))
      DO UPDATE SET
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        status = EXCLUDED.status
      RETURNING
        id,
        code,
        name,
        description,
        status;
    `,[t.defaultOrganizationCode,t.defaultOrganizationName,t.defaultOrganizationDescription??null,t.defaultOrganizationStatus])).rows[0]}async function qe(e,t,r){await e.query(`
            DELETE FROM user_roles
            WHERE user_id = $1
              AND role_id <> $2
        `,[t,r]),await e.query(`
            INSERT INTO user_roles (
                user_id,
                role_id
            )
            VALUES ($1, $2)
            ON CONFLICT (
                user_id,
                role_id
            )
            DO NOTHING
        `,[t,r])}async function Be(e,t,r,a){if((await e.query(`
                SELECT COUNT(*)::INTEGER AS count
                FROM user_roles ur
                INNER JOIN roles r
                    ON r.id = ur.role_id
                WHERE ur.user_id = $1
                  AND r.code = 'developer'
            `,[t.id])).rows[0].count!==1)throw new Error("Developer bootstrap role assignment validation failed.");if((await e.query(`
                SELECT COUNT(*)::INTEGER AS count
                FROM user_roles ur
                WHERE ur.role_id = $1
            `,[r.id])).rows[0].count!==1)throw new Error("Developer role must have exactly one assigned user.");if((await e.query(`
                SELECT COUNT(*)::INTEGER AS count
                FROM user_roles ur
                WHERE ur.role_id = $1
            `,[a.id])).rows[0].count!==0&&s.debug("Super Admin role already has a user assignment. Existing assignment will be preserved."),(await e.query(`
                SELECT COUNT(*)::INTEGER AS count
                FROM roles
                WHERE code IN (
                    'developer',
                    'superadmin'
                )
            `)).rows[0].count!==2)throw new Error("Developer and Super Admin system-role validation failed.");s.info("RBAC bootstrap state validated successfully.",{developerUserId:t.id,developerRoleId:r.id,superadminRoleId:a.id})}async function Ge(){xe(),ke();let e=Me();await T.initialize();try{await C(async t=>{let r=k(t);await r.query("SET LOCAL app.rbac_bootstrap = 'true'");let a=new Map;for(let c of w){let u=await He(r,c);a.set(u.code,u)}let i=a.get("developer"),n=a.get("superadmin");if(!i||!n)throw new Error("Required system roles are unavailable.");let E=new Map;for(let c of S){let u=await Ve(r,c);E.set(u.code,u)}for(let c of G){let u=E.get(c);if(!u)throw new Error(`Developer permission was not found: ${c}`);await q(r,i.id,u.id)}for(let c of B){let u=E.get(c);if(!u)throw new Error(`Super Admin permission was not found: ${c}`);await q(r,n.id,u.id)}let d=await Fe(r,e),A=await $e(r,e);s.info("Default organization ensured.",{organizationId:A.id,organizationCode:A.code}),await qe(r,d.id,i.id),await Be(r,d,i,n),s.info("Initial RBAC bootstrap completed.",{roleCount:w.length,permissionCount:S.length,developerUser:d.email,superadminUserCount:0})})}finally{await T.close()}}try{await Ge(),s.info("RBAC bootstrap seeder completed successfully.")}catch(e){s.error("RBAC bootstrap seeder failed.",{message:e.message,stack:e.stack}),process.exitCode=1}
